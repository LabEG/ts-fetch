export * from "./models/index.js";
export * from "./contructors/TsFetch.js";
export * from "./contructors/CrudHttpRepository.js";

import { TsFetch } from "./contructors/TsFetch.js";

const instance = new TsFetch();

export const tfetch: typeof instance.send = instance.send.bind(instance);
export const tf: typeof tfetch = tfetch;
