import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { tmpdir } from "node:os";

const npm = process.env.npm_execpath;
const versions = JSON.parse(readFileSync("package-lock.json", "utf8")).packages;
const typescript = process.env.TFETCH_TYPESCRIPT;
const serializer = process.env.TFETCH_SERIALIZABLE ?? versions["node_modules/ts-serializable"].version;
const [nodeMajor] = process.versions.node.split(".");
const nodeTypes = versions["node_modules/@types/node"].version;
const dir = mkdtempSync(join(tmpdir(), "tfetch-consumer-"));
const tsc = resolve(typescript ? dir : ".", "node_modules/typescript/bin/tsc");

const run = (...args) => {
    execFileSync(process.execPath, args, { cwd: dir, stdio: "inherit" });
};

const install = (...packages) => {
    run(npm, "install", "--ignore-scripts", "--no-audit", "--no-fund", "--save-exact", ...packages);
};

const compile = (lib, types) => {
    const compilerOptions = {
        target: "ES2022",
        module: "NodeNext",
        strict: true,
        experimentalDecorators: true,
        lib: ["ES2022", ...lib],
        types,
        skipLibCheck: false
    };
    writeFileSync(join(dir, "tsconfig.json"), JSON.stringify({ compilerOptions }));
    run(tsc, "--project", "tsconfig.json");
};

const runExamples = async (examples) => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (input, options) => {
        const url = new URL(input);
        assert.equal(url.origin, "https://example.com");
        if (url.pathname === "/number") {
            return Promise.resolve(Response.json(42));
        }
        if (url.pathname === "/error") {
            return Promise.resolve(new Response("Not found", { status: 404 }));
        }
        if (options.method === "PUT" || options.method === "DELETE") {
            return Promise.resolve(new Response(null, { status: 204 }));
        }
        return Promise.resolve(Response.json({ name: "Ada", age: 30, email: "ada@example.com" }));
    };
    try {
        for (const example of examples) {
            // eslint-disable-next-line no-await-in-loop -- Do not deduplicate calls across unrelated examples.
            await import(pathToFileURL(`${example}.js`).href);
        }
    } finally {
        globalThis.fetch = originalFetch;
    }
};

try {
    // Keep npm 10 from printing prepare output before the JSON even with --ignore-scripts.
    const pack = [npm, "pack", "--ignore-scripts", "--foreground-scripts=false", "--json", "--pack-destination", dir];
    const [archive] = JSON.parse(execFileSync(process.execPath, pack, { encoding: "utf8" }));
    const files = archive.files.map(({ path }) => path);
    const metadata = ["package.json", "README.md", "CHANGELOG.md", "LICENSE"];
    for (const path of ["dist/index.js", "dist/index.d.ts", ...metadata]) {
        assert.ok(files.includes(path), `Missing ${path} in ${archive.filename}`);
    }
    assert.ok(files.every((path) => path.startsWith("dist/") || metadata.includes(path)));

    writeFileSync(join(dir, "package.json"), JSON.stringify({ private: true, type: "module" }));
    copyFileSync(new URL("./consumer.ts", import.meta.url), join(dir, "consumer.ts"));
    install(`./${archive.filename}`, `ts-serializable@${serializer}`, ...(typescript ? [`typescript@${typescript}`] : []));
    const readme = readFileSync(join(dir, "node_modules/@labeg/tfetch/README.md"), "utf8");
    const examples = Array.from(readme.matchAll(/```typescript\r?\n(?<code>[\s\S]*?)```/gu), (match, index) => {
        const example = join(dir, `example-${index}`);
        writeFileSync(`${example}.ts`, match.groups.code);
        return example;
    });
    assert.ok(examples.length > 0, "No TypeScript examples found in the packed README");

    // Test DOM consumers before @types/node brings in undici-types transitively.
    run(tsc, "--version");
    compile(["DOM", "DOM.Iterable"], []);
    run(tsc, "--project", "tsconfig.json", "--noEmit", "--strictNullChecks", "false");
    run("consumer.js");
    await runExamples(examples);
    if (process.argv.includes("--browser") || process.env.TFETCH_BROWSERS === "1") {
        const { checkBrowsers } = await import("./browser.js");
        await checkBrowsers(dir);
    }
    install(`@types/node@${nodeTypes.startsWith(`${nodeMajor}.`) ? nodeTypes : nodeMajor}`);
    compile([], ["node"]);
    process.stdout.write(`${archive.filename}: DOM, Node ${process.versions.node} and ${examples.length} README examples passed.\n`);
} finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
}
