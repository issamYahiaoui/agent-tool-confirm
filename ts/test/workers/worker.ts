// A Worker that runs the shared vectors with the Web Crypto keys and answers with the results.
// test/workers.test.ts bundles it and serves it from workerd through Miniflare.
import vectors from '../../../spec/vectors.json' with { type: 'json' };
import { runVectors, type Vectors } from './web-vectors.ts';

export default {
  async fetch(): Promise<Response> {
    const results = await runVectors(vectors as unknown as Vectors);
    return Response.json({ runtime: navigator.userAgent, results });
  },
};
