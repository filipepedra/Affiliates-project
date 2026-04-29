/* eslint-disable @typescript-eslint/no-require-imports */
const { getDefaultConfig } = require("expo/metro-config");
const path = require("path");

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, "../..");

const config = getDefaultConfig(projectRoot);

// Watch the monorepo root so Metro sees changes to packages/
config.watchFolders = [workspaceRoot];

// Map the bare specifier to the physical package directory
config.resolver.extraNodeModules = {
  "@teller/open-finance-shared": path.resolve(
    workspaceRoot,
    "packages/open-finance-shared"
  ),
};

module.exports = config;
