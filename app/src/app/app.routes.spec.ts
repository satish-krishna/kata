import { routes } from './app.routes';

describe('routes', () => {
  it('maps the Workbench screens the library, the hoshin 2.x change screens and the mode choice', () => {
    expect(routes.map((r) => r.path)).toEqual(['', 'library', 'changes', 'mode']);
  });
});
