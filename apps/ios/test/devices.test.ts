import { describe, expect, it } from 'vitest';
import { installTargets } from '../scripts/devices.ts';

const device = (name: string, udid: string, platform: string, reality: string, pairingState = 'paired') => ({
  deviceProperties: { name },
  hardwareProperties: { platform, reality, udid },
  connectionProperties: { pairingState },
});

describe('the devices `just install-ios` and `just uninstall-ios` act on', () => {
  it('takes every paired iPhone and iPad, and no simulator, Apple TV or unpaired device', () => {
    const json = JSON.stringify({
      result: {
        devices: [
          device('Phone', 'phone-1', 'iOS', 'physical'),
          device('Big iPad', 'ipad-1', 'iOS', 'physical'),
          device('Small iPad', 'ipad-2', 'iOS', 'physical'),
          device('TV', 'tv-1', 'tvOS', 'physical'),
          device('iPhone 18 Pro', 'sim-1', 'iOS', 'simulated'),
          device('Friend’s phone', 'phone-2', 'iOS', 'physical', 'unpaired'),
        ],
      },
    });
    expect(installTargets(json)).toEqual([
      { name: 'Phone', udid: 'phone-1' },
      { name: 'Big iPad', udid: 'ipad-1' },
      { name: 'Small iPad', udid: 'ipad-2' },
    ]);
  });

  it('finds none in an empty list', () => {
    expect(installTargets('{"result":{"devices":[]}}')).toEqual([]);
    expect(installTargets('{}')).toEqual([]);
  });
});
