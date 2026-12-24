export class TsFetchError extends Error {

    public status: number | null;

    public body: string | null = null;

    public method?: string;

    public url?: string;

    public constructor (message: string, status: number | null = null, options?: ErrorOptions) {
        super(message, options);

        this.name = new.target.name;
        this.status = status;
    }

}
