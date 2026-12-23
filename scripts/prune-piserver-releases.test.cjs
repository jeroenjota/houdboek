const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { pruneReleases } = require("./prune-piserver-releases.cjs");

const currentId = "release-AAAAAAAAAA";
const previousId = "release-BBBBBBBBBB";
const oldId = "release-CCCCCCCCCC";

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "houdboek-releases-"));
  t.after(() => fs.rmSync(root, { recursive: true }));
  const app = path.join(root, "app");
  const web = path.join(root, "web");
  for (const base of [app, web]) {
    for (const id of [currentId, previousId, oldId]) {
      fs.mkdirSync(path.join(base, "releases", id), { recursive: true });
    }
    fs.symlinkSync(path.join(base, "releases", currentId), path.join(base, "current"));
  }
  return {
    app,
    web,
    current: path.join(app, "releases", currentId),
    previous: path.join(app, "releases", previousId),
  };
}

test("bewaart de huidige en vorige API- en webrelease", (t) => {
  const { app, web, current, previous } = fixture(t);
  pruneReleases(app, web, current, previous);

  for (const base of [app, web]) {
    assert.deepEqual(fs.readdirSync(path.join(base, "releases")).sort(), [currentId, previousId]);
  }
});

test("verwijdert niets als de actieve releases niet overeenkomen", (t) => {
  const { app, web, current, previous } = fixture(t);
  fs.unlinkSync(path.join(web, "current"));
  fs.symlinkSync(path.join(web, "releases", oldId), path.join(web, "current"));

  assert.throws(() => pruneReleases(app, web, current, previous), /komen niet overeen/);
  assert.ok(fs.existsSync(path.join(app, "releases", oldId)));
  assert.ok(fs.existsSync(path.join(web, "releases", oldId)));
});

test("weigert symbolische links als te verwijderen releases", (t) => {
  const { app, web, current, previous } = fixture(t);
  const link = path.join(web, "releases", "release-DDDDDDDDDD");
  fs.symlinkSync(path.join(web, "releases", oldId), link);

  assert.throws(() => pruneReleases(app, web, current, previous), /Ongeldige releasemap/);
  assert.ok(fs.existsSync(path.join(app, "releases", oldId)));
});

test("verwijdert geen oude releases als de vorige versie onbekend is", (t) => {
  const { app, web, current } = fixture(t);
  assert.throws(() => pruneReleases(app, web, current, ""), /geen vorige release bekend/);
  assert.ok(fs.existsSync(path.join(app, "releases", oldId)));
});
