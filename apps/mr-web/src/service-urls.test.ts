import { describe, expect, test } from 'vite-plus/test';
import { serviceUrls } from './service-urls';

describe('serviceUrls', () => {
  test('in development follows the page host (a headset opens the LAN IP)', () => {
    expect(serviceUrls({ hostname: '192.168.1.20' }, { PROD: false })).toEqual({
      api: 'https://192.168.1.20:8787',
      auth: 'https://192.168.1.20:8788',
    });
  });

  test('in development on the desktop uses localhost', () => {
    expect(serviceUrls({ hostname: 'localhost' }, { PROD: false })).toEqual({
      api: 'https://localhost:8787',
      auth: 'https://localhost:8788',
    });
  });

  test('in production uses the service hosts', () => {
    expect(serviceUrls({ hostname: 'moxia.ut42tech.com' }, { PROD: true })).toEqual({
      api: 'https://moxia-api.ut42tech.com',
      auth: 'https://moxia-auth.ut42tech.com',
    });
  });

  test('explicit URLs win over both', () => {
    const env = {
      PROD: true,
      VITE_API_URL: 'https://a.example',
      VITE_AUTH_URL: 'https://b.example',
    };
    expect(serviceUrls({ hostname: 'localhost' }, env)).toEqual({
      api: 'https://a.example',
      auth: 'https://b.example',
    });
  });
});
