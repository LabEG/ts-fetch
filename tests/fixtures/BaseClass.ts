import { Serializable, jsonObject } from "ts-serializable";

@jsonObject({
    onError (error) {
        throw error;
    }
})
export class BaseClass extends Serializable {}
