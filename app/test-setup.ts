import { diagrams } from './src/app/lib/mermaid';

// Mermaid is a large package. Its first import in a worker is cold and blocks that worker for seconds under
// full-suite load, past the 5s test timeout, in whichever test first mounts a document with a diagram (the mock
// context and spec documents have one). So no test draws a real diagram unless it overrides this spy.
beforeEach(() => {
  vi.spyOn(diagrams, 'render').mockResolvedValue('<svg></svg>');
});
