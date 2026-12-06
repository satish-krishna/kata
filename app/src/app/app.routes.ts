import { Routes } from '@angular/router';
import { provideWorkbenchChanges } from './changes/workbench-changes';
import { modeGuard } from './core/mode/mode.guard';

export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    data: { ownStatusBar: true },
    canActivate: [modeGuard],
    loadComponent: () => import('./workbench/workbench').then((m) => m.Workbench),
  },
  { path: 'library', data: { ownStatusBar: true }, loadComponent: () => import('./library/library').then((m) => m.Library) },
  {
    path: 'changes',
    providers: provideWorkbenchChanges(),
    loadComponent: () => import('./changes/changes-page').then((m) => m.ChangesPage),
  },
  { path: 'mode', loadComponent: () => import('./mode/mode-screen').then((m) => m.ModeScreen) },
];
