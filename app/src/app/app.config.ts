import { ApplicationConfig, inject, provideAppInitializer, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter } from '@angular/router';
import { provideSpartanHlm } from '@spartan-ng/helm/utils';
import { provideKataTransport } from './core/transport/provide-kata-transport';
import { routes } from './app.routes';
import { BrandStore } from './core/brand/brand.store';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(), provideRouter(routes), provideSpartanHlm(), provideKataTransport(),
    // The brand is applied before the first screen renders, so the window never shows one brand and then another.
    provideAppInitializer(() => inject(BrandStore).load()),
  ],
};
