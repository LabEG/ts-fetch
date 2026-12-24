import labegStyle from "@labeg/code-style";

/** @type {import("eslint").Linter.Config} */
export default [
    ...labegStyle,
    // Compiled against the installed tarball, not the workspace's TypeScript project.
    { ignores: ["tests/test-package/consumer.ts"] },
    {
        rules: {
            // Drop usage reflect-metadata, use self store for metadata
            "@typescript-eslint/no-unsafe-type-assertion": "off"
        }
    },
    {
        files: ["tests/**/*.spec.ts"],
        rules: {
            "@typescript-eslint/no-floating-promises": [
                "error",
                {
                    allowForKnownSafeCalls: [
                        { from: "package", name: "describe", package: "node:test" },
                        { from: "package", name: "it", package: "node:test" }
                    ]
                }
            ]
        }
    }
];
