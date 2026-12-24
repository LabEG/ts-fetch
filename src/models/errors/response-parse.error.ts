import { TsFetchError } from "./ts-fetch.error.js";

export class ResponseParseError extends TsFetchError {

    public declare readonly method: string;

    public declare readonly url: string;

    public declare readonly status: number;

    public declare readonly body: string;

    public constructor (cause: unknown, request: { method: string; address: string }, payload: { status: number; body: string }) {
        super("Invalid JSON in response.", payload.status, { cause });
        this.method = request.method;
        this.url = request.address;
        this.body = payload.body;
    }

}
