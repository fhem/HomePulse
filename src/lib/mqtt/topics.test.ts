import { describe, expect, it } from 'vitest';
import {
  buildFhemCommandTopic,
  buildSharedConfigTopic,
  buildSubscribeWildcard,
  isSharedConfigTopic,
  parseFhemReadingTopic,
} from './topics';

describe('MQTT topic routing', () => {
  it('parses FHEM MQTT_GENERIC_BRIDGE reading topics', () => {
    expect(parseFhemReadingTopic('fhem/wz_Thermostat/measured-temp', 'fhem')).toEqual({
      device: 'wz_Thermostat',
      reading: 'measured-temp',
    });

    expect(parseFhemReadingTopic('smarthome/wz_Lampe/pct', '/smarthome/')).toEqual({
      device: 'wz_Lampe',
      reading: 'pct',
    });
  });

  it('ignores outbound /set command echoes and bridge topics', () => {
    expect(parseFhemReadingTopic('fhem/wz_Lampe/set', 'fhem')).toBeNull();
    expect(parseFhemReadingTopic('fhem/wz_Lampe/set/pct', 'fhem')).toBeNull();
    expect(parseFhemReadingTopic('fhem/bridge/state', 'fhem')).toBeNull();
    expect(parseFhemReadingTopic('other/wz_Lampe/state', 'fhem')).toBeNull();
  });

  it('builds command topics for bare and state styles', () => {
    expect(buildFhemCommandTopic('wz_Lampe', 'state', 'fhem', 'bare')).toBe(
      'fhem/wz_Lampe/set'
    );
    expect(buildFhemCommandTopic('wz_Lampe', 'state', 'fhem', 'state')).toBe(
      'fhem/wz_Lampe/set/state'
    );
    expect(buildFhemCommandTopic('wz_Lampe', 'pct', 'fhem', 'bare')).toBe(
      'fhem/wz_Lampe/set/pct'
    );
    expect(buildSubscribeWildcard('fhem')).toBe('fhem/#');
  });

  it('routes retained shared-config topic without colliding with device readings', () => {
    expect(buildSharedConfigTopic('fhem')).toBe('fhem/_homepulse/set/config');
    expect(buildSharedConfigTopic('/smarthome/')).toBe(
      'smarthome/_homepulse/set/config'
    );
    expect(isSharedConfigTopic('fhem/_homepulse/set/config', 'fhem')).toBe(true);
    expect(isSharedConfigTopic('fhem/wz_Lampe/set/config', 'fhem')).toBe(false);
    expect(parseFhemReadingTopic('fhem/_homepulse/set/config', 'fhem')).toBeNull();
    expect(parseFhemReadingTopic('fhem/_homepulse/state', 'fhem')).toBeNull();
  });
});
