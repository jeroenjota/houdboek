const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

function mockDocker(bin) {
  fs.writeFileSync(path.join(bin, "docker"), `#!/usr/bin/env bash
case "$1" in
  context)
    if [[ "$2" == show ]]; then printf 'default\\n'; else printf 'unix:///var/run/docker.sock\\n'; fi ;;
  port)
    if [[ "\${BAD_PORT:-}" == 1 ]]; then printf '0.0.0.0:3307\\n'; else printf '0.0.0.0:3306\\n'; fi ;;
  exec) shift 3; exec "$@" ;;
  *) exit 1 ;;
esac
`, { mode: 0o755 });
}

test("back-ups, rotatie en herstel van de doeldatabase", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "houdboek-sync-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const bin = path.join(dir, "bin");
  const home = path.join(dir, "home");
  fs.mkdirSync(bin);
  fs.mkdirSync(home);
  mockDocker(bin);
  fs.symlinkSync(path.resolve(__dirname, "../node_modules"), path.join(dir, "node_modules"));
  fs.writeFileSync(path.join(dir, ".env"), 'DB_NAME=fixture\nDB_USER=test\nDB_PASSWORD="private value"\n');
  fs.writeFileSync(path.join(bin, "mariadb"), `#!/usr/bin/env bash
printf '%s\\n' "$*" >> "$TEST_LOG"
case "$*" in
  *"SELECT DEFAULT_CHARACTER_SET_NAME"*) if [[ "\${BAD_ENCODING:-}" != 1 ]]; then printf 'utf8mb4\\tutf8mb4_general_ci\\n'; fi ;;
  *"CREATE DATABASE IF NOT EXISTS"*) if [[ "\${FAIL_CREATE:-}" == 1 ]]; then exit 1; fi ;;
  *"DROP DATABASE"*) ;;
  *fixture) cat > "$TEST_IMPORT" ;;
esac
`, { mode: 0o755 });
  fs.writeFileSync(path.join(bin, "mariadb-dump"), `#!/usr/bin/env bash
if [[ "\${FAIL_DUMP:-}" == 1 ]]; then exit 1; fi
printf '%s\\n' 'CREATE TABLE example (id INT);'
`, { mode: 0o755 });
  const env = {
    ...process.env,
    HOME: home,
    PATH: `${bin}:${process.env.PATH}`,
    TEST_LOG: path.join(dir, "calls"),
    TEST_IMPORT: path.join(dir, "import"),
  };
  const run = (action, options = {}) => spawnSync("bash", [
    path.join(__dirname, "database-sync-helper.sh"), action, "development", dir,
  ], { encoding: "utf8", env: { ...env, ...options.env }, input: options.input });
  const backups = path.join(home, ".local/share/houdboek/db-backups");

  for (let i = 0; i < 4; i++) {
    const result = run("backup");
    assert.equal(result.status, 0, result.stderr);
  }
  const saved = fs.readdirSync(backups).sort();
  assert.equal(saved.length, 3);
  assert.equal(fs.statSync(backups).mode & 0o777, 0o700);
  const snapshot = fs.readFileSync(path.join(backups, saved[0]), "utf8");
  assert.match(snapshot, /^-- HOUDBOEK_ENCODING utf8mb4 utf8mb4_general_ci\n/);
  assert.equal(fs.statSync(path.join(backups, saved[0])).mode & 0o777, 0o600);
  assert.notEqual(run("backup", { env: { FAIL_DUMP: "1" } }).status, 0);
  assert.deepEqual(fs.readdirSync(backups).sort(), saved);
  assert.notEqual(run("backup", { env: { BAD_ENCODING: "1" } }).status, 0);
  assert.deepEqual(fs.readdirSync(backups).sort(), saved);
  assert.notEqual(run("backup", { env: { BAD_PORT: "1" } }).status, 0);
  assert.deepEqual(fs.readdirSync(backups).sort(), saved);
  assert.notEqual(run("check", { env: { DOCKER_HOST: "tcp://example.test:2375" } }).status, 0);

  const before = fs.readFileSync(env.TEST_LOG, "utf8");
  assert.notEqual(run("restore", { input: "invalid\n" }).status, 0);
  assert.equal(fs.readFileSync(env.TEST_LOG, "utf8"), before);
  assert.notEqual(run("restore", { input: snapshot, env: { FAIL_CREATE: "1" } }).status, 0);
  assert.doesNotMatch(fs.readFileSync(env.TEST_LOG, "utf8"), /DROP DATABASE/);
  const restored = run("restore", { input: snapshot });
  assert.equal(restored.status, 0, restored.stderr);
  assert.match(fs.readFileSync(env.TEST_LOG, "utf8"), /DROP DATABASE `fixture`; CREATE DATABASE `fixture` CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci/);
  assert.equal(fs.readFileSync(env.TEST_IMPORT, "utf8"), "CREATE TABLE example (id INT);\n");
  assert.doesNotMatch(fs.readFileSync(env.TEST_LOG, "utf8"), /private value/);
});

test("synchronisatie handelt succes en importfouten per omgeving veilig af", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "houdboek-sync-flow-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const bin = path.join(dir, "bin");
  const home = path.join(dir, "home");
  const scripts = path.join(dir, "scripts");
  fs.mkdirSync(bin);
  fs.mkdirSync(home);
  fs.mkdirSync(scripts);
  mockDocker(bin);
  fs.symlinkSync(path.resolve(__dirname, "../node_modules"), path.join(dir, "node_modules"));
  for (const name of ["database-sync-helper.sh", "sync-piserver-database.sh"]) {
    fs.copyFileSync(path.join(__dirname, name), path.join(scripts, name));
  }
  fs.writeFileSync(path.join(dir, ".env"), "DB_NAME=fixture\nDB_USER=test\n");
  fs.writeFileSync(path.join(bin, "mariadb"), `#!/usr/bin/env bash
case "$*" in
  *"SELECT DEFAULT_CHARACTER_SET_NAME"*) printf 'utf8mb4\\tutf8mb4_general_ci\\n' ;;
  *fixture) cat > /dev/null; if [[ "\${FAIL_LOCAL_IMPORT:-}" == 1 ]]; then exit 1; fi ;;
esac
`, { mode: 0o755 });
  fs.writeFileSync(path.join(bin, "mariadb-dump"), `#!/usr/bin/env bash
printf 'CREATE TABLE example (id INT);\\n'
`, { mode: 0o755 });
  fs.writeFileSync(path.join(bin, "ssh"), `#!/usr/bin/env bash
printf '%s\\n' "$*" >> "$TEST_LOG"
case "$*" in
  *sudo*) if [[ "$*" != *" -tt "* ]] || [[ ! -t 0 ]]; then exit 1; fi ;;
esac
case "$*" in
  *"mktemp -d"*) printf '/home/jeroen/apps/houdboek/.database-sync-ABC12345\\n' ;;
  *"cat > "*"/source.sql"*) if [[ "\${FAIL_UPLOAD:-}" == 1 ]]; then exit 1; fi; cat > "$TEST_REMOTE_FILE" ;;
  *"cat >"*) cat > /dev/null ;;
  *"cat "*"/source.sql"*) cat "$TEST_REMOTE_FILE" ;;
  *"systemctl show"*) printf 'active\\n' ;;
  *"helper.sh' 'dump'"*) printf '%s\\n' '-- HOUDBOEK_ENCODING utf8mb4 utf8mb4_general_ci' 'CREATE TABLE example (id INT);' > "$TEST_REMOTE_FILE" ;;
  *"helper.sh' 'restore'"*) test -s "$TEST_REMOTE_FILE"; if [[ "\${FAIL_RESTORE:-}" == 1 ]]; then exit 1; fi ;;
esac
`, { mode: 0o755 });
  const env = {
    ...process.env,
    HOME: home,
    PATH: `${bin}:${process.env.PATH}`,
    TEST_LOG: path.join(dir, "ssh.log"),
    TEST_REMOTE_FILE: path.join(dir, "remote.sql"),
  };
  const run = (direction, fail, failUpload = false) => {
    fs.writeFileSync(env.TEST_LOG, "");
    const label = direction === "naar-productie" ? "PRODUCTIE" : "DEVELOPMENT";
    const result = spawnSync("script", [
      "-q", "-e", "-c", `bash ${path.join(scripts, "sync-piserver-database.sh")} ${direction}`, "/dev/null",
    ], { encoding: "utf8", input: `OVERSCHRIJF ${label}\n`, env: {
      ...env, FAIL_RESTORE: fail ? "1" : "0", FAIL_LOCAL_IMPORT: fail ? "1" : "0",
      FAIL_UPLOAD: failUpload ? "1" : "0",
    } });
    return { result, calls: fs.readFileSync(env.TEST_LOG, "utf8") };
  };
  const success = run("naar-productie", false);
  assert.equal(success.result.status, 0, success.result.stdout + success.result.stderr);
  assert.match(success.calls, /-tt .*sudo -v/);
  assert.match(success.calls, /-tt .*helper.sh' 'restore'.*< .*source.sql/);
  assert.match(fs.readFileSync(env.TEST_REMOTE_FILE, "utf8"), /^-- HOUDBOEK_ENCODING/);
  assert.match(success.calls, /systemctl stop houdboek-api/);
  assert.match(success.calls, /systemctl start houdboek-api/);
  assert.match(success.calls, /rmdir .*\.deploy-lock/);
  const uploadFailure = run("naar-productie", false, true);
  assert.notEqual(uploadFailure.result.status, 0);
  assert.doesNotMatch(uploadFailure.calls, /helper.sh' 'restore'/);
  assert.match(uploadFailure.calls, /systemctl start houdboek-api/);
  assert.match(uploadFailure.calls, /rmdir .*\.deploy-lock/);
  const failure = run("naar-productie", true);
  assert.notEqual(failure.result.status, 0);
  assert.match(failure.calls, /systemctl stop houdboek-api/);
  assert.doesNotMatch(failure.calls, /systemctl start houdboek-api/);
  assert.doesNotMatch(failure.calls, /rmdir .*\.deploy-lock/);
  assert.match(failure.result.stdout, /API blijft gestopt/);
  const development = run("naar-development", false);
  assert.equal(development.result.status, 0, development.result.stdout + development.result.stderr);
  assert.match(development.calls, /-tt .*helper.sh' 'dump'.*> .*source.sql/);
  assert.match(development.calls, /cat .*source.sql/);
  assert.match(development.calls, /systemctl start houdboek-api/);
  const developmentFailure = run("naar-development", true);
  assert.notEqual(developmentFailure.result.status, 0);
  assert.match(developmentFailure.calls, /systemctl start houdboek-api/);
  assert.match(developmentFailure.result.stdout, /Development kan onvolledig zijn/);
});

test("Docker-database kan een export volledig terugzetten", {
  skip: process.env.HOUDBOEK_DB_INTEGRATION !== "1",
}, async (t) => {
  const mysql = require("mysql2/promise");
  const dotenv = require("dotenv");
  const root = path.resolve(__dirname, "..");
  const config = dotenv.parse(fs.readFileSync(path.join(root, ".env")));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "houdboek-sync-integration-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.symlinkSync(path.join(root, "node_modules"), path.join(dir, "node_modules"));
  const database = `houdboek_sync_test_${process.pid}_${Date.now()}`;
  const values = {
    DB_HOST: config.DB_HOST || "127.0.0.1",
    DB_PORT: config.DB_PORT || "3306",
    DB_NAME: database,
    DB_USER: config.DB_USER,
    DB_PASSWORD: config.DB_PASSWORD || "",
  };
  fs.writeFileSync(path.join(dir, ".env"), Object.entries(values)
    .map(([key, value]) => `${key}=${JSON.stringify(value)}`).join("\n"), { mode: 0o600 });
  const connection = await mysql.createConnection({
    host: values.DB_HOST, port: Number(values.DB_PORT),
    user: values.DB_USER, password: values.DB_PASSWORD,
  });
  let created = false;
  try {
    await connection.query(`CREATE DATABASE \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci`);
    created = true;
    await connection.query(`CREATE TABLE \`${database}\`.voorbeeld (id INT PRIMARY KEY, tekst TEXT NOT NULL)`);
    const text = "é".repeat(16000);
    await connection.query(`INSERT INTO \`${database}\`.voorbeeld VALUES (1, ?)`, [text]);
    const run = (action, input) => spawnSync("bash", [
      path.join(__dirname, "database-sync-helper.sh"), action, "development", dir,
    ], { encoding: "utf8", input, maxBuffer: 5 * 1024 * 1024 });
    const dump = run("dump");
    assert.equal(dump.status, 0, dump.stderr);
    await connection.query(`INSERT INTO \`${database}\`.voorbeeld VALUES (2, 'vervangen')`);
    const restore = run("restore", dump.stdout);
    assert.equal(restore.status, 0, restore.stderr);
    const [rows] = await connection.query(`SELECT id, tekst FROM \`${database}\`.voorbeeld`);
    assert.deepEqual(rows, [{ id: 1, tekst: text }]);
    const [[schema]] = await connection.query(
      "SELECT DEFAULT_COLLATION_NAME AS collation_name FROM information_schema.SCHEMATA WHERE SCHEMA_NAME = ?",
      [database],
    );
    assert.equal(schema.collation_name, "utf8mb4_general_ci");
  } finally {
    if (created) await connection.query(`DROP DATABASE \`${database}\``);
    await connection.end();
  }
});
