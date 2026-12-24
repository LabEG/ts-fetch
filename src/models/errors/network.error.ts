import { TsFetchError } from "./ts-fetch.error.js";

export class NetworkError extends TsFetchError {

    public declare readonly method: string;

    public declare readonly url: string;

    public constructor (cause: unknown, request: { method: string; address: string }, status: number | null = null) {
        const { method, address } = request;
        super(`Failed to ${status === null ? "send request" : "read response"} for ${method}.`, status, { cause });
        this.method = method;
        this.url = address;
    }

}
