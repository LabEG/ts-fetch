# TypeScript Serializable Fetch

![npm version](https://img.shields.io/npm/v/@labeg/tfetch.svg)
![npm downloads](https://img.shields.io/npm/dm/@labeg/tfetch.svg)
![GitHub](https://img.shields.io/github/license/LabEG/ts-fetch.svg)
![build status](https://github.com/LabEG/ts-fetch/workflows/Test%20Pull%20Request/badge.svg)
[![CodeQL](https://github.com/LabEG/ts-fetch/workflows/CodeQL%20Advanced/badge.svg)](https://github.com/LabEG/ts-fetch/security/code-scanning)

A small library for sending serialized data and receiving deserialized data with strict data type checking. This library is built on top of the Fetch API and provides additional features like request deduplication, error handling, and support for serializable classes.

## Installation

Install the ESM package and its peer dependency:

```bash
npm install @labeg/tfetch ts-serializable@^6
```

Import from `@labeg/tfetch`. Both `tfetch` and its alias `tf` are named exports. No `reflect-metadata` import is required. The model examples use `experimentalDecorators: true` in `tsconfig.json`.

## Compatibility

| Environment | Supported and checked in CI |
| --- | --- |
| Node.js | Current patches of 22.x, 24.x and 26.x, using native Fetch and matching `@types/node` |
| TypeScript consumers | 5.9.x and 6.0.x, with either DOM or Node.js types |
| `ts-serializable` | `^6.0.0`; CI checks 6.0.0 and the latest 6.x release |
| Browsers | Chromium 161, Firefox 162 and WebKit 27.2 (Playwright 1.66.1) |

The browser tests use the installed npm archive, not just DOM declarations. Browser deployments need native Fetch, `TextDecoder` and ESM. Timeouts require `AbortSignal.timeout()` and, when combined with a caller signal, `AbortSignal.any()`. Streaming uploads depend on browser and server support.

To verify a checkout, run `npm ci` and `npm run check`. For the browser suite, run `npx playwright install --only-shell chromium firefox webkit` once, then `npm run test:browser`. The three browsers run sequentially. CI pairs TypeScript 5.9 with `ts-serializable` 6.0.0 and TypeScript 6.0 with the latest 6.x on each Node.js line. Both pairs also run in browsers on Node.js 26.

## Migrating to 1.0

1. **Imports and models.** Use the package root for new code. Historical `dist/` imports, including the spelling `dist/contructors/TsFetch.js`, remain available except for `dist/models/errors/net.error.js`. Upgrade `ts-serializable` to 6.x. Pass `returnType: User` or `[User]`; a generic argument alone cannot tell the runtime how to construct a model.
2. **Response types.** Replace `0`, `true` and `""` with `Number`, `Boolean` and `String`. Replace `[0]`, `[true]` and `[""]` with `[Number]`, `[Boolean]` and `[String]`. The value forms remain deprecated aliases in 1.x. Numeric strings and mixed arrays no longer pass as numbers. Omit `returnType` for endpoints with no result, such as a `204` response.
3. **Errors.** Replace `NetError` with `TsFetchError` from `@labeg/tfetch` to catch all client errors, or `HttpError` to catch only unsuccessful HTTP responses. Use `NetworkError` and `ResponseParseError` instead of checking for native `TypeError` and `SyntaxError`. The original error is available as `cause`. See [Error handling](#error-handling).
4. **Concurrent requests.** GET (including the implicit default) and HEAD share in-flight work by method and final URL, not headers. The first caller controls cancellation. Use `deduplicate: false` for independent requests, or one client per user. Completed results are not cached.
5. **Repositories.** Pass raw keys in placeholder order; do not pre-encode them. For `apiRoot = "/orgs/{org}/teams/{team}/users"`, `getById("a/b", 2, 3)` requests `/orgs/2/teams/3/users/a%2Fb`. Missing or extra keys reject with `RangeError` before sending. `getPaged()` and `getGraphById()` still require subclass implementations and otherwise reject with `Method not implemented.`

## Usage

### Basic Usage

```typescript
import { tfetch } from "@labeg/tfetch";

// Example with primitive types
const fetchNumber = async () => {
    const result: number = await tfetch({
        url: "https://example.com/number",
        returnType: Number
    });
    console.log(result); // Logs the number fetched from the API
};

await fetchNumber();
```

### Response types

`returnType` determines how each successful response is read, regardless of its `Content-Type`.

| `returnType` | Result | Empty body (including HEAD and 204) |
| --- | --- | --- |
| Omitted | `undefined`, without parsing the body | `undefined` |
| `String` | Raw text, including whitespace and any JSON quotes | `""` |
| `Number` or `Boolean` | A finite JSON number or a JSON boolean, respectively | `ResponseTypeError` |
| `[Number]`, `[Boolean]` or `[String]` | A JSON array of numbers, booleans or strings, respectively | `ResponseTypeError` |
| `Object` or `[Object]` | A `Record<string, unknown>` or an array of such records | `ResponseTypeError` |
| `User` or `[User]` | A JSON object or array of objects deserialized into `Serializable` instances | `ResponseTypeError` |
| `Blob` or `ArrayBuffer` | Bytes without UTF-8 conversion | Empty blob or buffer |

JSON values are not coerced: `false` stays `false`, and `"42"` is not a number. An empty JSON array `[]` is valid for an array result. Every element must match the requested type; for example, `[1, "x"]` with `returnType: [Number]` raises a `ResponseTypeError` at `response[1]`.

For JSON results, a whitespace-only body counts as empty. `Object` rejects `null`, arrays and primitive values. Narrow its properties before using them.

TypeScript infers `number`, `boolean` and `string` from the primitive markers, not literal types. Without `returnType` the result is `Promise<void>`. A type argument alone cannot request a model: pass `returnType: User`, not `tfetch<User>({ url })`.

### Binary responses

```typescript
import { tfetch } from "@labeg/tfetch";

const report = await tfetch({
    url: "https://example.com/report",
    returnType: Blob
});
console.log(report.size, report.type);
```

Upload `Blob`, `ArrayBuffer`, typed array views and `ReadableStream` directly as `body`; the client sets `duplex: "half"` for streams on supporting platforms.

### Client defaults

```typescript
import { TsFetch, type TsFetchOptions } from "@labeg/tfetch";

const options: TsFetchOptions = {
    baseUrl: "https://example.com/api/",
    headers: () => ({ "Accept-Language": Intl.DateTimeFormat().resolvedOptions().locale }),
    credentials: "include",
    timeout: 5000,
    deduplicate: true
};
const api = new TsFetch(options);
const data = await api.send({
    url: "items?tag=old",
    query: { tag: ["new", "sale"], page: 0, active: false },
    headers: { Accept: "application/json" },
    timeout: 1000,
    returnType: Object
});
// GET https://example.com/api/items?tag=old&tag=new&tag=sale&page=0&active=false
console.log(data);
```

Request options override client defaults. `headers` accepts static Fetch headers or a synchronous function evaluated on every call. Headers merge in this order: subclass `setHeaders()`, client headers, input `Request` headers, call headers. Later values win. A `Request` also supplies its own credentials unless overridden by the call.

`baseUrl` follows `new URL(path, baseUrl)` rules: use a trailing slash and a relative path to keep `/api/`. A leading slash starts at the origin root. Absolute URLs keep their own origin, so only use trusted destinations with client-wide authorization headers.

`query` accepts a record or `URLSearchParams`. Values are appended after existing parameters, before the fragment. Repeated keys and array entries keep their order. `null`, `undefined` and empty arrays are omitted; `false`, `0` and empty strings are sent. The input URL and search parameters are not mutated.

`timeout` is in milliseconds. By default there is no timeout; `timeout: 0` disables an inherited one. When enabled, the client uses `AbortSignal.timeout()` and combines it with an existing signal via `AbortSignal.any()`. Whichever aborts first determines the reason. A custom `fetch` must honor the supplied signal.

```typescript
import { TsFetch } from "@labeg/tfetch";

const client = new TsFetch({ fetch: async () => Response.json([1, 2]) });
const ids: number[] = await client.send({ url: "/ids", returnType: [Number] });
console.log(ids); // [1, 2]
```

### Working with Serializable Classes

To use automatic deserialization with classes, you need to use the [ts-serializable](https://github.com/LabEG/Serializable) library to define your models:

```typescript
import { tfetch } from "@labeg/tfetch";
import { Serializable, jsonProperty } from "ts-serializable";

class User extends Serializable {
    @jsonProperty(String)
    public name: string = "";

    @jsonProperty(String)
    public email: string = "";

    @jsonProperty(Number)
    public age: number = 0;
}

const fetchUser = async () => {
    const result: User = await tfetch({
        url: "https://example.com/api/user/1",
        returnType: User
    });
    console.log(result instanceof User); // true
    console.log(result.name); // Properly deserialized
};

await fetchUser();
```

### POST Request with Body

```typescript
import { tfetch } from "@labeg/tfetch";

const createUser = async () => {
    const result = await tfetch({
        method: "POST",
        url: "https://example.com/api/users",
        body: {
            name: "John Doe",
            email: "john@example.com"
        },
        returnType: Object
    });
    console.log(result);
};

await createUser();
```

### Custom Headers

```typescript
import { tfetch } from "@labeg/tfetch";

const fetchWithHeaders = async () => {
    const result = await tfetch({
        method: "GET",
        url: "https://example.com/api/data",
        headers: {
            "Authorization": "Bearer your-token-here",
            "X-Custom-Header": "custom-value"
        },
        returnType: Object
    });
    console.log(result);
};

await fetchWithHeaders();
```

### All HTTP Methods

```typescript
import { tfetch } from "@labeg/tfetch";

// GET request
const getData = async () => {
    return await tfetch({
        method: "GET",
        url: "https://example.com/api/resource",
        returnType: Object
    });
};

// POST request
const postData = async () => {
    return await tfetch({
        method: "POST",
        url: "https://example.com/api/resource",
        body: { data: "value" },
        returnType: Object
    });
};

// PUT request
const updateData = async () => {
    return await tfetch({
        method: "PUT",
        url: "https://example.com/api/resource/1",
        body: { data: "updated value" }
    });
};

// DELETE request
const deleteData = async () => {
    return await tfetch({
        method: "DELETE",
        url: "https://example.com/api/resource/1"
    });
};

await getData();
await postData();
await updateData();
await deleteData();
```

### Advanced Fetch Options

You can pass the Fetch options supported by your environment's `RequestInit`. For example, browser types include `cache`, but the Node.js 22 types do not.

```typescript
import { tfetch } from "@labeg/tfetch";

const advancedRequest = async () => {
    const result = await tfetch({
        method: "POST",
        url: "https://example.com/api/data",
        body: { key: "value" },
        returnType: Object,
        // Standard Fetch API options
        credentials: "include",
        mode: "cors",
        redirect: "follow",
        referrerPolicy: "no-referrer",
        signal: AbortSignal.timeout(5000), // 5 second timeout
    });
    console.log(result);
};

await advancedRequest();
```

### Working with FormData

```typescript
import { tfetch } from "@labeg/tfetch";

const uploadFile = async (file: File) => {
    const formData = new FormData();
    formData.append("file", file);
    formData.append("description", "My file");

    const result = await tfetch({
        method: "POST",
        url: "https://example.com/api/upload",
        body: formData,
        returnType: Object
    });
    console.log(result);
};

await uploadFile(new File(["hello"], "example.txt"));
```

### CRUD Operations with `CrudHttpRepository`

```typescript
import { CrudHttpRepository } from "@labeg/tfetch";
import { Serializable, jsonProperty } from "ts-serializable";

class User extends Serializable {
    @jsonProperty(String)
    public name = "";
}

class UserRepository extends CrudHttpRepository<User> {
    protected apiRoot = "https://example.com/api/user";
    protected modelConstructor = User;
}

const repository = new UserRepository();
const user = await repository.getById(1);
console.log(user.name);
```

### Error Handling

All errors below extend `TsFetchError`. Catch specific errors first, including `BackError` before `HttpError`. The client adds `method`, `url` and `status` (`null` before a response). HTTP and JSON errors also include the raw text in `body`. Avoid logging sensitive URLs or bodies.

| Error | Meaning |
| --- | --- |
| `HttpError` | Unsuccessful HTTP response. Override `handleError` for server-specific formats such as XML. |
| `BackError` | An `HttpError` with a JSON media type or a body starting with `{` after whitespace. Override `parseBackendError` to customize it. |
| `NetworkError` | Fetch or body read failed. The original failure is `cause`. |
| `ResponseParseError` | Invalid JSON. The original `SyntaxError` is `cause`. |
| `ResponseTypeError` | The decoded shape or primitive type does not match the requested type. |

Cancellation reasons, timeouts and model exceptions such as `DeserializationError` propagate unchanged. The client suppresses built-in model warnings without changing global serializer settings.

```typescript
import { HttpError, TsFetchError, tfetch } from "@labeg/tfetch";

try {
    await tfetch({ url: "https://example.com/error" });
} catch (error) {
    if (error instanceof HttpError) {
        console.log(error.method, error.status);
    } else if (error instanceof TsFetchError) {
        console.log(error.name, error.message);
    } else {
        throw error;
    }
}
```

### Request deduplication

By default, concurrent GET or HEAD calls on the same `TsFetch` instance share one network request when **both the method and final URL (including query parameters) match**. The `tfetch` and `tf` helpers share a single instance. An omitted method defaults to GET unless the input `Request` specifies another method. Set `deduplicate: false` on a client or a single call to send independent requests. A call can opt back in with `deduplicate: true`.

This behavior assumes **one signed-in user per browser client**. Headers (including `Authorization`), credentials and other options do not affect the key. The first call supplies the network options, so aborting its request cancels it for all callers. A later caller's `signal` does not control the shared request. Use separate `TsFetch` instances for different users or when the same URL needs different request options.

Only the buffered bytes and response metadata are shared. Each call uses its own `returnType`, so callers get independent model instances and binary results. A parsing error in one call does not affect the others. The entry is removed once the body is read or the request fails or is aborted. Completed responses are not cached by the library.
