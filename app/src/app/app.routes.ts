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
  { path: 'sdlc', loadComponent: () => import('./sdlc/home/sdlc-home').then((m) => m.SdlcHome) },
  {
    path: 'sdlc/:system/context/:repo',
    loadComponent: () => import('./sdlc/context/context-page').then((m) => m.ContextPage),
  },
  {
    path: 'sdlc/:system/:change',
    loadComponent: () => import('./sdlc/change/change-page').then((m) => m.ChangePage),
  },
  {
    path: 'changes',
    providers: provideWorkbenchChanges(),
    loadComponent: () => import('./changes/changes-page').then((m) => m.ChangesPage),
  },
  { path: 'mode', loadComponent: () => import('./sdlc/mode/mode-screen').then((m) => m.ModeScreen) },
];
