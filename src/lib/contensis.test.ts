import { afterEach, describe, expect, test } from 'bun:test';
import {
  type ContensisConfig,
  createDeliveryClient,
  getDeliveryClient,
  resetDeliveryClient,
  rootUrlForAlias,
} from './contensis';

const validConfig: ContensisConfig = {
  alias: 'leif',
  projectId: 'test1',
  accessToken: 'read-only-token',
};

afterEach(() => {
  resetDeliveryClient();
});

describe('rootUrlForAlias', () => {
  test('derives the cloud Delivery API URL from an alias', () => {
    expect(rootUrlForAlias('leif')).toBe('https://api-leif.cloud.contensis.com');
  });
});

describe('createDeliveryClient', () => {
  test('builds a client whose rootUrl is derived from ALIAS', () => {
    const client = createDeliveryClient(validConfig);
    expect(client.clientConfig.rootUrl).toBe('https://api-leif.cloud.contensis.com');
    expect(typeof client.nodes.getRoot).toBe('function');
  });

  test('is not memoized — each call returns a fresh client', () => {
    expect(createDeliveryClient(validConfig)).not.toBe(createDeliveryClient(validConfig));
  });

  const requiredKeys: Array<keyof ContensisConfig> = ['alias', 'projectId', 'accessToken'];
  test.each(requiredKeys)('throws a clear config error when %s is missing', (key) => {
    const broken = { ...validConfig, [key]: '' };
    expect(() => createDeliveryClient(broken)).toThrow(key);
  });
});

describe('getDeliveryClient', () => {
  test('returns the same instance across calls (memoization)', () => {
    expect(getDeliveryClient(validConfig)).toBe(getDeliveryClient(validConfig));
  });

  test('resetDeliveryClient clears the memoized instance', () => {
    const first = getDeliveryClient(validConfig);
    resetDeliveryClient();
    expect(getDeliveryClient(validConfig)).not.toBe(first);
  });
});
