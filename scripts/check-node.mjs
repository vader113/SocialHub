// SocialHub pre-install guard.
//
// better-sqlite3 11.x only publishes prebuilt binaries for Node 20, 21 and 22.
// On newer Node releases npm has to compile it from source, and that build
// fails on almost every machine because it needs the ClangCL/MSVC toolset.
// Failing here turns a 3000-line C++ error into a one-line instruction.

const major = Number(process.versions.node.split(".")[0]);

if (major >= 20 && major <= 22) {
  process.exit(0);
}

const lines = [
  "",
  "======================================================================",
  `SocialHub needs Node.js 20, 21 or 22 (22 LTS recommended).`,
  `This machine is running Node v${process.versions.node}.`,
  "",
  "better-sqlite3 ships prebuilt binaries only for Node 20-22. On newer",
  "Node, npm must compile it from C++ and that build fails unless the full",
  "ClangCL / MSVC toolchain is installed (the MSB8020 error).",
  "",
  "Fix (recommended):",
  "  1. Download the Node.js 22 LTS installer from https://nodejs.org/en/download",
  "  2. Install it - it replaces the current Node version",
  "  3. Close and reopen the terminal, then run: node -v  (should print v22.x)",
  "  4. Delete the node_modules folder in the project",
  "  5. Run: npm install",
  "",
  "If you must keep the current Node version, skip the native build scripts",
  "and let electron-rebuild fetch the Electron binary instead:",
  "",
  "  npm install --ignore-scripts",
  "  node node_modules\\electron\\install.js      (Windows)",
  "  node node_modules/electron/install.js       (Linux)",
  "  npm run rebuild",
  "",
  "======================================================================",
  "",
];

console.error(lines.join("\n"));
process.exit(1);
