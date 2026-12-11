import { TestBed } from '@angular/core/testing';
import { BrandProblemPage } from './brand-problem';

describe('BrandProblemPage', () => {
  it('names the bundle and lists every problem', () => {
    const fixture = TestBed.createComponent(BrandProblemPage);
    fixture.componentRef.setInput('problem', { source: '/brands/bad', issues: ['one', 'two'] });
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('.k-brandproblem__source')?.textContent).toBe('/brands/bad');
    expect([...el.querySelectorAll('li')].map((li) => li.textContent)).toEqual(['one', 'two']);
  });
});
