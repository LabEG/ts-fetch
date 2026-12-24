import { chromium, firefox, webkit } from "playwright";
import { join, relative, sep } from "node:path";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const origin = "https://tfetch.test";

const modulePath = /^\/node_modules\/(?:@labeg\/tfetch|ts-serializable)\/dist\/[\w./-]+\.js$/u;

const serveModule = (route, path, { dir, imports }) => {
    if (path === "/") {
        const body = `<script type="importmap">${JSON.stringify({ imports })}</script>`;
        return route.fulfill({ contentType: "text/html", body });
    }
    if (path === "/consumer.js" || modulePath.test(path)) {
        return route.fulfill({ path: join(dir, path), contentType: "text/javascript" });
    }
    return route.fulfill({ status: 404, body: "Not found" });
};

const exerciseClient = async () => {
    await import("/consumer.js");
    const { tfetch, HttpError, TsFetchError } = await import("@labeg/tfetch");
    const [items, raw] = await Promise.all([
        tfetch({ url: "/items", query: { page: 1 }, returnType: [Number], timeout: 5000 }),
        tfetch({ url: "/items?page=1", returnType: String })
    ]);
    const bytes = await tfetch({ url: "/file", returnType: ArrayBuffer });
    const status = await tfetch({ url: "/missing" }).catch((error) => {
        if (!(error instanceof HttpError && error instanceof TsFetchError)) {
            throw error;
        }
        return error.status;
    });
    return { items, raw: JSON.parse(raw), bytes: Array.from(new Uint8Array(bytes)), status };
};

const checkBrowser = async (engine, dir, imports) => {
    const browser = await engine.launch();
    try {
        const page = await browser.newPage();
        let calls = 0;
        await page.route("**/*", (route) => {
            const url = new URL(route.request().url());
            if (url.origin !== origin) {
                return route.abort();
            }
            if (url.pathname === "/items" && url.search === "?page=1") {
                calls += 1;
                return route.fulfill({ json: [1, 2] });
            }
            if (url.pathname === "/file") {
                return route.fulfill({ body: Buffer.from([0, 255, 128]), contentType: "application/octet-stream" });
            }
            return serveModule(route, url.pathname, { dir, imports });
        });
        await page.goto(origin);
        assert.deepEqual(await page.evaluate(exerciseClient), { items: [1, 2], raw: [1, 2], bytes: [0, 255, 128], status: 404 });
        assert.equal(calls, 1);
        process.stdout.write(`Installed package passed ${engine.name()} ${browser.version()}\n`);
    } finally {
        await browser.close();
    }
};

export const checkBrowsers = async (dir) => {
    const installed = createRequire(join(dir, "package.json"));
    const entry = (name) => `/${relative(dir, installed.resolve(name)).replaceAll(sep, "/")}`;
    const imports = {
        "@labeg/tfetch": entry("@labeg/tfetch"),
        "@labeg/tfetch/": "/node_modules/@labeg/tfetch/",
        "ts-serializable": entry("ts-serializable")
    };

    for (const engine of [chromium, firefox, webkit]) {
        // eslint-disable-next-line no-await-in-loop -- Only one browser should be running at a time.
        await checkBrowser(engine, dir, imports);
    }
};
