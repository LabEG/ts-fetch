import { DeserializationError, type Serializable } from "ts-serializable";
import type { RequestOptions, TsFetchOptions, TsQuery, TsRequestInit } from "./TsFetchOptions.js";
import { BackError } from "../models/errors/back.error.js";
import { BufferedResponse } from "./BufferedResponse.js";
import { HttpError } from "../models/errors/http.error.js";
import { NetworkError } from "../models/errors/network.error.js";
import { TsFetchError } from "../models/errors/ts-fetch.error.js";

export type { TsFetchOptions, TsQuery, TsRequestInit } from "./TsFetchOptions.js";

type Primitive = boolean | number | string;
type PrimitiveConstructor = BooleanConstructor | NumberConstructor | StringConstructor;
type Widen<T extends Primitive> = T extends number ? number : T extends string ? string : boolean;

interface PreparedRequest {
    method: string;
    address: string;
    url: RequestOptions["url"];
    init: RequestInit;
    fetch: typeof globalThis.fetch;
    deduplicate: boolean;
    timeout?: number;
}

export class TsFetch {

    protected readonly requestCache = new Map<string, Promise<BufferedResponse>>();

    private readonly clientOptions: TsFetchOptions;

    public constructor (options: TsFetchOptions = {}) {
        this.clientOptions = options;
    }

    private static async transport<T> (request: PreparedRequest, operation: () => Promise<T>, status?: number): Promise<T> {
        try {
            return await operation();
        } catch (cause: unknown) {
            const signal = request.init.signal ?? (request.url instanceof globalThis.Request ? request.url.signal : void 0);
            signal?.throwIfAborted();
            if (cause instanceof TsFetchError || cause instanceof DeserializationError ||
                (cause instanceof Error && ["AbortError", "TimeoutError"].includes(cause.name))) {
                throw cause;
            }
            throw new NetworkError(cause, request, status);
        }
    }

    private static serializeBody (body: RequestOptions["body"], headers: Headers): RequestInit["body"] {
        if (body instanceof FormData) {
            // Fetch must generate the boundary for this specific multipart body.
            headers.delete("content-type");
            return body;
        }
        if (ArrayBuffer.isView(body)) {
            return new Uint8Array(body.buffer, body.byteOffset, body.byteLength);
        }
        if (
            body instanceof ArrayBuffer ||
            body instanceof Blob ||
            (typeof ReadableStream !== "undefined" && body instanceof ReadableStream) ||
            body instanceof URLSearchParams ||
            body === null || typeof body !== "object"
        ) {
            return body;
        }
        if (!headers.has("content-type")) {
            headers.set("content-type", "application/json");
        }
        return JSON.stringify(body);
    }

    private static queryParams (query: TsQuery): URLSearchParams {
        if (query instanceof URLSearchParams) {
            return query;
        }
        const params = new URLSearchParams();
        for (const [key, values] of Object.entries(query)) {
            for (const value of Array.isArray(values) ? values : [values]) {
                if (value !== void 0 && value !== null) {
                    params.append(key, String(value));
                }
            }
        }
        return params;
    }

    private static resolveUrl (input: RequestOptions["url"], baseUrl?: string | URL, query?: TsQuery): RequestOptions["url"] {
        const resolved = typeof input === "string" && baseUrl !== void 0 ? new URL(input, baseUrl).href : input;
        const params = query ? TsFetch.queryParams(query).toString() : "";
        if (params === "") {
            return resolved;
        }
        if (resolved instanceof globalThis.Request) {
            return new globalThis.Request(TsFetch.appendQuery(resolved.url, params), resolved);
        }
        return TsFetch.appendQuery(String(resolved), params);
    }

    // Keep relative paths relative and preserve the original query encoding.
    private static appendQuery (url: string, params: string): string {
        const hash = url.indexOf("#");
        const path = hash < 0 ? url : url.slice(0, hash);
        const queryStart = path.indexOf("?");
        let separator = queryStart < 0 ? "?" : "&";
        if (queryStart >= 0 && (queryStart === path.length - 1 || path.endsWith("&"))) {
            separator = "";
        }
        return `${path}${separator}${params}${hash < 0 ? "" : url.slice(hash)}`;
    }

    public async send (options: TsRequestInit<void>): Promise<void>;

    public async send<T extends typeof Blob | typeof ArrayBuffer> (options: TsRequestInit<T>): Promise<InstanceType<T>>;

    public async send<T extends PrimitiveConstructor> (options: TsRequestInit<T>): Promise<ReturnType<T>>;

    public async send<T extends PrimitiveConstructor> (options: TsRequestInit<readonly [T]>): Promise<ReturnType<T>[]>;

    /** @deprecated Pass Number, Boolean or String instead of a primitive value. */
    public async send<T extends Primitive> (options: TsRequestInit<T>): Promise<Widen<T>>;

    /** @deprecated Pass [Number], [Boolean] or [String] instead of primitive values. */
    public async send<T extends readonly Primitive[]> (options: TsRequestInit<T>): Promise<Widen<T[number]>[]>;

    public async send (options: TsRequestInit<ObjectConstructor>): Promise<Record<string, unknown>>;

    public async send (options: TsRequestInit<readonly [ObjectConstructor]>): Promise<Record<string, unknown>[]>;

    public async send<T extends Serializable> (options: TsRequestInit<new () => T>): Promise<T>;

    public async send<T extends Serializable> (options: TsRequestInit<readonly [new () => T]>): Promise<T[]>;

    public async send (options: TsRequestInit<unknown>): Promise<unknown> {
        const { returnType, ...init } = options;
        const payload = await this.getPayload(this.prepareRequest(init));
        return payload.decode(returnType);
    }

    protected async handleError (response: Response, request?: PreparedRequest): Promise<Response> {
        if (response.ok) {
            return response;
        }

        const body = request ? await TsFetch.transport(request, async () => response.text(), response.status) : await response.text();
        const mediaType = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
        const backend = mediaType === "application/json" || mediaType?.endsWith("+json") === true || body.trimStart().startsWith("{");
        const error = backend ?
            this.parseBackendError(response, body) :
            new HttpError(`${response.status.toString()} - ${response.statusText}`);
        error.status = response.status;
        error.body = body;

        throw error;
    }

    // eslint-disable-next-line @typescript-eslint/class-methods-use-this -- Subclasses can supply instance-specific headers.
    protected setHeaders (): Headers {
        return new Headers();
    }

    // eslint-disable-next-line @typescript-eslint/class-methods-use-this -- Subclasses can override backend error parsing.
    protected parseBackendError (response: Response, body: string): BackError {
        return Object.assign(new BackError(`${response.status.toString()} - ${response.statusText}`), { body });
    }

    private prepareHeaders (input: RequestOptions["url"], explicit: TsFetchOptions["headers"]): Headers {
        const headers = new Headers(this.setHeaders());
        const setHeader = (value: string, name: string): void => headers.set(name, value);
        const inherited = input instanceof globalThis.Request ? input.headers : void 0;
        for (const source of [this.clientOptions.headers, inherited, explicit]) {
            if (source) {
                new Headers(typeof source === "function" ? source() : source).forEach(setHeader);
            }
        }
        return headers;
    }

    private prepareRequest (options: RequestOptions): PreparedRequest {
        const { url, body, query, baseUrl, fetch, timeout, deduplicate, headers: explicit, ...init } = options;
        const headers = this.prepareHeaders(url, explicit);
        const input = TsFetch.resolveUrl(url, baseUrl ?? this.clientOptions.baseUrl, query);
        const credentials = init.credentials ?? (url instanceof globalThis.Request ? url.credentials : this.clientOptions.credentials);
        if (typeof ReadableStream !== "undefined" && body instanceof ReadableStream) {
            init.duplex = "half";
        }
        return {
            url: input,
            address: input instanceof globalThis.Request ? input.url : String(input),
            method: (init.method ?? (input instanceof globalThis.Request ? input.method : "GET")).toUpperCase(),
            init: { ...init, credentials, headers, body: TsFetch.serializeBody(body, headers) },
            fetch: fetch ?? this.clientOptions.fetch ?? globalThis.fetch,
            timeout: timeout ?? this.clientOptions.timeout,
            deduplicate: deduplicate ?? this.clientOptions.deduplicate ?? true
        };
    }

    private async getPayload (request: PreparedRequest): Promise<BufferedResponse> {
        const { method, address } = request;
        if (!request.deduplicate || (method !== "GET" && method !== "HEAD")) {
            return this.executeRequest(request);
        }

        const cacheKey = `${method} ${address}`;
        const pending = this.requestCache.get(cacheKey);
        if (pending) {
            return pending;
        }

        const response = this.executeRequest(request).finally(() => {
            this.requestCache.delete(cacheKey);
        });
        this.requestCache.set(cacheKey, response);
        return response;
    }

    private async executeRequest (request: PreparedRequest): Promise<BufferedResponse> {
        const { url, init, timeout } = request;
        const signal = init.signal ?? (url instanceof globalThis.Request ? url.signal : void 0);
        if (timeout !== void 0 && timeout !== 0) {
            const deadline = AbortSignal.timeout(timeout);
            init.signal = signal ? AbortSignal.any([signal, deadline]) : deadline;
        }

        return this.readResponse(request);
    }

    private async readResponse (request: PreparedRequest): Promise<BufferedResponse> {
        const { fetch, url, init } = request;
        const response = await TsFetch.transport(request, async () => fetch(url, init));
        try {
            const checked = await this.handleError(response, request);
            const bytes = await TsFetch.transport(request, async () => checked.arrayBuffer(), checked.status);
            return new BufferedResponse(checked, bytes, request);
        } catch (cause: unknown) {
            if (cause instanceof TsFetchError) {
                cause.method ??= request.method;
                cause.url ??= request.address;
            }
            throw cause;
        }
    }

}
