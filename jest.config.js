/** @type {import('ts-jest').JestConfigWithTsJest} */
module.exports = {
  preset: "ts-jest",
  testEnvironment: "jsdom",
  setupFilesAfterEnv: ["<rootDir>/jest.setup.ts"],
  moduleNameMapper: {
    "^@/(.*)$": "<rootDir>/src/$1",
    "^@teller/open-finance-shared$":
      "<rootDir>/packages/open-finance-shared/src/index.ts",
    "^server-only$": "<rootDir>/src/__mocks__/server-only.ts",
  },
  transform: {
    "^.+\\.(t|j)sx?$": ["ts-jest", { tsconfig: "tsconfig.test.json" }],
  },
  transformIgnorePatterns: [
    "node_modules/(?!(query-string|decode-uri-component|filter-obj|split-on-first)/)",
  ],
  modulePathIgnorePatterns: [
    "<rootDir>/.pi/",
    "<rootDir>/apps/mobile/",
    "<rootDir>/mobile/",
  ],
  testPathIgnorePatterns: ["<rootDir>/.pi/"],
};
