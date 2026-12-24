import {
    BackError, CrudHttpRepository, HttpError, NetworkError, PageListQuery, PageMeta, PagedList,
    ResponseParseError, ResponseTypeError, TsFetch, TsFetchError, type TsFetchOptions, type TsRequestInit, tf, tfetch
} from "@labeg/tfetch";
import { DeserializationError, Serializable, jsonObject, jsonProperty } from "ts-serializable";

// Historic entry points must reference the same classes as the package root.
import { tfetch as original } from "@labeg/tfetch/dist/index.js";
import { TsFetch as Client } from "@labeg/tfetch/dist/contructors/TsFetch.js";
import { CrudHttpRepository as Repository } from "@labeg/tfetch/dist/contructors/CrudHttpRepository.js";
import { TsFetchError as BaseError } from "@labeg/tfetch/dist/models/index.js";
import { BackError as Backend } from "@labeg/tfetch/dist/models/errors/back.error.js";
import type { IGraphQuery } from "@labeg/tfetch/dist/models/view-models/graph-query.vm.js";
import { PageListQuery as Query } from "@labeg/tfetch/dist/models/view-models/page-list-query.vm.js";
import { PageMeta as Meta } from "@labeg/tfetch/dist/models/view-models/page-meta.vm.js";
import { PagedList as List } from "@labeg/tfetch/dist/models/view-models/paged-list.vm.js";

if (original !== tfetch || tf !== tfetch || Client !== TsFetch || Repository !== CrudHttpRepository ||
    Backend !== BackError || BaseError !== TsFetchError || Query !== PageListQuery || Meta !== PageMeta || List !== PagedList) {
    throw new Error("Incompatible package entry points");
}

@jsonObject({ onError (error) { throw error; } })
class User extends Serializable {
    @jsonProperty(String)
    public name = "";
}

// Exact equality also catches literal types and accidental any.
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;
type Assert<T extends true> = T;

export function checkTypes (url: string, repository: CrudHttpRepository<User>, graph: IGraphQuery): void {
    const client = new TsFetch();
    const options: TsRequestInit<typeof User> = { url, returnType: User, body: new FormData() };
    const results = Promise.all([
        tfetch({ url }), tf({ url, returnType: Number }), client.send({ url, returnType: Boolean }),
        tfetch({ url, returnType: String }), tfetch({ url, returnType: [Number] }),
        tf({ url, returnType: [Boolean] as const }), client.send({ url, returnType: [String] }),
        tfetch({ url, returnType: Object }), tfetch({ url, returnType: [Object] }),
        client.send<User>(options), tfetch({ url, returnType: User }), tf({ url, returnType: [User] }),
        tfetch({ url, returnType: Blob }), tfetch({ url, returnType: ArrayBuffer }),
        repository.getById("a/b", 2), repository.getAll(), repository.getPaged(), repository.getGraphById(1, graph)
    ] as const);
    type Contract = Assert<Equal<Awaited<typeof results>, [
        void, number, boolean, string, number[], boolean[], string[], Record<string, unknown>, Record<string, unknown>[],
        User, User, User[], Blob, ArrayBuffer, User, User[], PagedList<User>, User
    ]>>;
    const legacy = [
        tfetch({ url, returnType: 0 }), tf({ url, returnType: true }), client.send({ url, returnType: "" }),
        tfetch({ url, returnType: [0] }), tf({ url, returnType: [true] }), client.send({ url, returnType: [""] })
    ] as const;
    type Legacy = Assert<Equal<typeof legacy, readonly [
        Promise<number>, Promise<boolean>, Promise<string>, Promise<number[]>, Promise<boolean[]>, Promise<string[]>
    ]>>;

    // @ts-expect-error A type argument is not a runtime descriptor.
    tfetch<User>({ url });
    // @ts-expect-error The alias must also require a descriptor.
    tf<boolean>({ url });
    // @ts-expect-error Date is not a Serializable model.
    client.send({ url, returnType: Date });
    // @ts-expect-error Plain constructors cannot be used as array descriptors.
    tfetch({ url, returnType: [class Plain {}] });
    // @ts-expect-error Query parameter values must be flat.
    tfetch({ url, query: { filter: { id: 1 } } });
}

const options: TsFetchOptions = { baseUrl: "https://example.test/", headers: () => ({ accept: "application/json" }) };
const query = { tag: ["a", null, "b"] };
let calls = 0;
const client = new TsFetch({
    ...options,
    fetch: async (url, init) => {
        calls++;
        const request = new Request(url, init);
        if (request.url !== "https://example.test/users?tag=a&tag=b" || !request.headers.has("accept")) {
            throw new Error("Client settings did not reach fetch");
        }
        return Response.json({ name: "Ada" });
    }
});
const [model, raw] = await Promise.all([
    client.send({ url: "users", query, returnType: User }),
    client.send({ url: "users", query, returnType: String })
]);
if (calls !== 1 || !(model instanceof User) || model.name !== "Ada" || JSON.parse(raw).name !== model.name) {
    throw new Error("Each caller must decode the shared bytes independently");
}

const invalid = "data:application/json,%7B%22name%22%3A1%7D";
const rejected = await tf({ url: invalid, returnType: User }).then(() => false, (error: unknown) => error instanceof DeserializationError);
if (!rejected || !(BackError.prototype instanceof HttpError)) {
    throw new Error("Unexpected public error contract");
}
for (const error of [NetworkError, HttpError, BackError, ResponseParseError, ResponseTypeError]) {
    if (!(error.prototype instanceof TsFetchError)) {
        throw new Error(`${error.name} must extend TsFetchError`);
    }
}
