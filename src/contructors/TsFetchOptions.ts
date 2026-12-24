type QueryValue = boolean | number | string | null | undefined;
export type TsQuery = URLSearchParams | Record<string, QueryValue | readonly QueryValue[]>;

export interface TsFetchOptions {
    baseUrl?: string | URL;
    headers?: RequestInit["headers"] | (() => RequestInit["headers"]);
    credentials?: RequestInit["credentials"];
    fetch?: typeof globalThis.fetch;

    /** Timeout in milliseconds. Use 0 to disable the client timeout. */
    timeout?: number;

    /** Share in-flight GET and HEAD requests by method and final URL. Defaults to true. */
    deduplicate?: boolean;
}

export interface RequestOptions extends Omit<RequestInit, "body" | "headers" | "credentials">, TsFetchOptions {
    url: string | URL | globalThis.Request;
    query?: TsQuery;
    body?: RequestInit["body"] | object;
    duplex?: "half";
}

// eslint-disable-next-line @typescript-eslint/no-invalid-void-type -- Unlike undefined, void stays distinct with strictNullChecks off.
export type TsRequestInit<T> = RequestOptions & (void extends T ? { returnType?: T } : { returnType: T });
