import { TestBed } from '@angular/core/testing';
import { ThemeToggle } from './theme-toggle';

describe('ThemeToggle', () => {
  it('names the theme a click moves to and emits on click', () => {
    const fixture = TestBed.createComponent(ThemeToggle);
    fixture.componentRef.setInput('theme', 'dark');
    fixture.detectChanges();
    const button: HTMLButtonElement = fixture.nativeElement.querySelector('button');
    expect(button.getAttribute('aria-label')).toBe('Switch to the light theme');
    let clicks = 0;
    fixture.componentInstance.toggle.subscribe(() => clicks++);
    button.click();
    expect(clicks).toBe(1);
    fixture.componentRef.setInput('theme', 'light');
    fixture.detectChanges();
    expect(button.getAttribute('aria-label')).toBe('Switch to the dark theme');
  });
});
