import { createContext, useContext } from 'react';

import type { ApiDeps } from './deps';

/** Provided once by `ApiProviders`; tests provide their own fakes. */
export const ApiDepsContext = createContext<ApiDeps | null>(null);

export function useApiDeps(): ApiDeps {
  const deps = useContext(ApiDepsContext);
  if (deps == null) throw new Error('useApiDeps must be used inside ApiProviders');
  return deps;
}
