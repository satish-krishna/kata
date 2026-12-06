import { provideRouter } from '@angular/router';
import { render } from '../../testing/render';
import { ModeStore } from '../core/mode/mode.store';
import { KataTransport } from '../core/transport/kata-transport';
import { MockTransport } from '../core/transport/mock-transport';
import { provideWorkbenchChanges } from './workbench-changes';
import { ChangesPage } from './changes-page';

describe('ChangesPage', () => {
  it('switches back to the Workbench mode from its badge', async () => {
    const { container, fixture } = await render(ChangesPage, {}, [provideRouter([]), { provide: KataTransport, useClass: MockTransport }, ...provideWorkbenchChanges()]);
    const switchTo = vi.spyOn(fixture.debugElement.injector.get(ModeStore), 'switchTo').mockResolvedValue();
    container.querySelector<HTMLButtonElement>('button[aria-label="Switch mode (AI-SDLC)"]')!.click();
    expect(switchTo).toHaveBeenCalledWith('workbench');
    expect(container.querySelector('kata-changes-screen')).not.toBeNull();
  });
});
