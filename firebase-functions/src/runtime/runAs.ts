/**
 * The one account every function of ours runs as.
 *
 * Without this, functions run as the project's default accounts, which hold a
 * near-full "editor" role. Naming one narrow account here keeps every function
 * on it: newer (v2) functions through setGlobalOptions below, older (v1)
 * functions through runAsV1(), which every v1 definition starts from.
 *
 * setGlobalOptions only affects v2 functions, and each v2 function reads it
 * when it is defined, so src/index.ts imports this module before anything
 * else. deployManifest.test.ts fails if any exported function misses the account.
 */

import * as functionsV1 from "firebase-functions/v1";
import { setGlobalOptions } from "firebase-functions/v2";

export const RUN_AS_SERVICE_ACCOUNT =
  "composer-functions@the-kinetic-alphabet.iam.gserviceaccount.com";

setGlobalOptions({ serviceAccount: RUN_AS_SERVICE_ACCOUNT });

/**
 * Start a v1 function definition that runs as RUN_AS_SERVICE_ACCOUNT.
 * Pass the function's own runtime options (timeout, memory, secrets); they are
 * kept, and the account is added. Returns a fresh builder each call, because
 * FunctionBuilder.runWith mutates the builder it is called on.
 */
export function runAsV1(
  options: functionsV1.RuntimeOptions = {}
): functionsV1.FunctionBuilder {
  return functionsV1.runWith({
    ...options,
    serviceAccount: RUN_AS_SERVICE_ACCOUNT,
  });
}
