const fs = require("node:fs");
const path = require("node:path");

const releaseName = /^release-[a-zA-Z0-9]{10}$/;

function pruneReleases(appRoot, webRoot, expectedRelease, previousRelease) {
  const appReleases = fs.realpathSync(path.join(appRoot, "releases"));
  const webReleases = fs.realpathSync(path.join(webRoot, "releases"));
  const current = fs.realpathSync(path.join(appRoot, "current"));
  const currentId = path.basename(current);
  const expected = fs.realpathSync(expectedRelease);

  if (
    current !== expected ||
    path.dirname(current) !== appReleases ||
    !releaseName.test(currentId) ||
    fs.realpathSync(path.join(webRoot, "current")) !== path.join(webReleases, currentId)
  ) {
    throw new Error("De actieve API- en webrelease komen niet overeen; opruimen afgebroken.");
  }

  const keep = new Set([currentId]);
  if (previousRelease) {
    const previous = fs.realpathSync(previousRelease);
    const previousId = path.basename(previous);
    if (
      path.dirname(previous) !== appReleases ||
      !releaseName.test(previousId) ||
      previousId === currentId ||
      fs.realpathSync(path.join(webReleases, previousId)) !== path.join(webReleases, previousId)
    ) {
      throw new Error("De vorige release is niet volledig; opruimen afgebroken.");
    }
    keep.add(previousId);
  }

  const remove = [];
  for (const root of [appReleases, webReleases]) {
    for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
      if (!releaseName.test(entry.name) || keep.has(entry.name)) continue;
      const target = path.join(root, entry.name);
      if (!entry.isDirectory() || fs.realpathSync(target) !== target) {
        throw new Error(`Ongeldige releasemap ${target}; opruimen afgebroken.`);
      }
      remove.push(target);
    }
  }

  if (!previousRelease && remove.length) {
    throw new Error("Er is geen vorige release bekend; opruimen afgebroken.");
  }
  for (const target of remove) {
    fs.rmSync(target, { recursive: true });
    console.log(`Verwijderd: ${target}`);
  }
}

if (require.main === module) {
  try {
    pruneReleases(
      "/home/jeroen/apps/houdboek",
      "/var/www/houdboek",
      process.argv[2],
      process.argv[3],
    );
  } catch (error) {
    console.error(`Opruimen mislukt: ${error.message}`);
    process.exitCode = 1;
  }
}

module.exports = { pruneReleases };
