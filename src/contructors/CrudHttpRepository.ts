
import type { IGraphQuery } from "../models/view-models/graph-query.vm.js";
import type { PageListQuery } from "../models/view-models/page-list-query.vm.js";
import type { PagedList } from "../models/view-models/paged-list.vm.js";
import type { Serializable } from "ts-serializable";
import { TsFetch } from "./TsFetch.js";

export abstract class CrudHttpRepository<T1 extends Serializable> extends TsFetch {

    protected abstract apiRoot: string;

    protected abstract modelConstructor: new () => T1;

    public async getById (id: number | string, ...keys: (number | string)[]): Promise<T1> {
        return this.send({
            method: "GET",
            url: this.buildUrl(keys, id),
            returnType: this.modelConstructor
        });
    }

    public async getAll (...keys: (number | string)[]): Promise<T1[]> {
        return this.send({
            method: "GET",
            url: this.buildUrl(keys),
            returnType: [this.modelConstructor]
        });
    }

    public async create (value: T1, ...keys: (number | string)[]): Promise<T1> {
        return this.send({
            method: "POST",
            url: this.buildUrl(keys),
            body: value,
            returnType: this.modelConstructor
        });
    }

    public async update (id: number | string, value: T1, ...keys: (number | string)[]): Promise<void> {
        return this.send({
            method: "PUT",
            url: this.buildUrl(keys, id),
            body: value
        });
    }

    public async delete (id: number | string, ...keys: (number | string)[]): Promise<void> {
        return this.send({
            method: "DELETE",
            url: this.buildUrl(keys, id)
        });
    }

    // eslint-disable-next-line @typescript-eslint/no-unused-vars, @typescript-eslint/class-methods-use-this
    public async getGraphById (_id: number | string, ..._keys: (IGraphQuery | number | string)[]): Promise<T1> {
        await Promise.resolve();
        throw new Error("Method not implemented.");
    }

    // eslint-disable-next-line @typescript-eslint/no-unused-vars, @typescript-eslint/class-methods-use-this
    public async getPaged (..._keys: (PageListQuery | number | string)[]): Promise<PagedList<T1>> {
        await Promise.resolve();
        throw new Error("Method not implemented.");
    }

    private buildUrl (keys: (number | string)[], id: number | string = ""): string {
        const parts = this.apiRoot.split(/\{[^{}/]+\}/u);
        const expected = parts.length - 1;
        if (keys.length !== expected) {
            throw new RangeError(`Expected ${expected.toString()} URL keys, received ${keys.length.toString()}.`);
        }

        let [url] = parts;
        for (const [index, key] of keys.entries()) {
            url += `${encodeURIComponent(key)}${parts[index + 1]}`;
        }
        const separator = url.endsWith("/") ? "" : "/";
        return `${url}${separator}${encodeURIComponent(id)}`;
    }

}
