const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

test("deployt API-afhankelijkheden en activeert via een SSH-terminal", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "houdboek-deploy-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const bin = path.join(dir, "bin");
  const root = path.join(dir, "project");
  const app = path.join(dir, "app");
  const release = path.join(app, "releases", "release-ABCDEFGHIJ");
  const previous = path.join(app, "releases", "release-KLMNOPQRST");
  fs.mkdirSync(bin);
  fs.mkdirSync(path.join(root, "scripts"), { recursive: true });
  fs.mkdirSync(path.join(release, "scripts"), { recursive: true });
  fs.mkdirSync(previous);
  fs.symlinkSync(previous, path.join(app, "current"));
  fs.writeFileSync(path.join(release, "package-lock.json"), "{}");
  fs.copyFileSync(path.join(__dirname, "deploy-piserver.sh"), path.join(root, "scripts", "deploy-piserver.sh"));

  const command = (name, body) => fs.writeFileSync(path.join(bin, name), `#!/usr/bin/env bash\n${body}\n`, { mode: 0o755 });
  command("npm", "exit 0");
  command("rsync", 'printf "%s\\n" "$*" >> "$TEST_RSYNC_LOG"');
  command("sudo", 'printf "%s\\n" "$*" >> "$TEST_SUDO_LOG"');
  command("curl", 'if [[ "${FAIL_STATUS:-}" == 1 ]]; then exit 1; fi');
  command("ssh", `
printf '%s\\n' "$*" >> "$TEST_SSH_LOG"
case "$*" in
  *"mktemp -d"*) printf '%s\\n' "$TEST_RELEASE" ;;
  *"cat > "*activate-release.sh*) cat > "$TEST_RELEASE/scripts/activate-release.sh" ;;
  *" -tt "*activate-release.sh*)
    [[ -t 0 ]] || exit 1
    bash "$TEST_RELEASE/scripts/activate-release.sh" "$TEST_RELEASE" "$TEST_APP"
    ;;
esac`);
  const env = {
    ...process.env,
    PATH: `${bin}:${process.env.PATH}`,
    TEST_RELEASE: release,
    TEST_APP: app,
    TEST_RSYNC_LOG: path.join(dir, "rsync.log"),
    TEST_SSH_LOG: path.join(dir, "ssh.log"),
    TEST_SUDO_LOG: path.join(dir, "sudo.log"),
  };
  const run = (failStatus) => spawnSync("script", [
    "-q", "-e", "-c", `bash ${path.join(root, "scripts", "deploy-piserver.sh")}`, "/dev/null",
  ], { encoding: "utf8", env: { ...env, FAIL_STATUS: failStatus ? "1" : "0" } });

  const success = run(false);
  assert.equal(success.status, 0, success.stdout + success.stderr);
  assert.match(fs.readFileSync(env.TEST_RSYNC_LOG, "utf8"), /server\/invoiceMail\.js server\/invoicePdf\.js/);
  assert.match(fs.readFileSync(env.TEST_RSYNC_LOG, "utf8"), /src\/invoiceNumber\.mjs src\/salesAccounts\.mjs src\/invoiceAmounts\.mjs src\/invoiceTemplate\.mjs src\/invoiceAttachments\.mjs/);
  assert.match(fs.readFileSync(env.TEST_SSH_LOG, "utf8"), /-tt .*activate-release\.sh/);
  assert.doesNotMatch(fs.readFileSync(env.TEST_SUDO_LOG, "utf8"), /(?:^|\s)-A(?:\s|$)/);
  assert.equal(fs.readlinkSync(path.join(app, "current")), release);
  assert.equal(fs.existsSync(path.join(release, "scripts", "activate-release.sh")), false);

  fs.unlinkSync(path.join(app, "current"));
  fs.symlinkSync(previous, path.join(app, "current"));
  const failure = run(true);
  assert.notEqual(failure.status, 0);
  assert.match(failure.stdout, /API-start mislukt/);
  assert.equal(fs.readlinkSync(path.join(app, "current")), previous);
  assert.equal(fs.existsSync(path.join(release, "scripts", "activate-release.sh")), false);
});
