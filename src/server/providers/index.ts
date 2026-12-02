import { duffel } from './duffel';
import { mock } from './mock';
import { serpapi } from './serpapi';
import { travelpayouts } from './travelpayouts';
import type { Provider } from './types';

export const PROVIDERS: Provider[] = [serpapi, duffel, travelpayouts, mock];

export const providerById = (id: string) => PROVIDERS.find((p) => p.id === id);
