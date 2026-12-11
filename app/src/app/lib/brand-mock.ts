import type { BrandLoad } from '@bindings/BrandLoad';
import type { Theme } from '@bindings/Theme';

/**
 * What a plain browser answers for the brand: the built-in Kata brand, whose stylesheet and mark `styles.css` already
 * carries (`tokens/brand.css`), so there is nothing to inject. The theme is the one picked in this session, else the
 * brand's dark default; `?demo=light` opens in the light theme. `?demo=brand-problem` answers a bundle the backend
 * refused, so the browser checks can see the problem page. The backend's own answers come from `brand.rs`; this is a
 * fixture, not a second owner.
 */
export function mockBrand(demo: string | null, picked: Theme | null): BrandLoad {
  if (demo === 'brand-problem') {
    return {
      kind: 'problem',
      source: 'C:\\Users\\dev\\.kata\\brand',
      issues: [
        'brand.json: themes.light contrast foreground on background is 1.32:1 (minimum 4.5:1)',
        'brand.json: assets.favicon names favicon.svg, which is not in the bundle',
      ],
    };
  }
  return {
    kind: 'ready',
    brand: {
      name: 'Kata Workbench',
      shortName: 'Kata',
      tagline: 'Compose a run-spec, launch it, watch it.',
      css: '',
      fontsCss: null,
      logoMark: '',
      favicon: '',
      theme: picked ?? (demo === 'light' ? 'light' : 'dark'),
      source: 'built-in',
    },
  };
}
