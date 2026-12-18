import axios from 'axios';

import { api, data } from '../utils/http';
import { createTestApp, type TestApp } from '../utils/test-app';

describe('Health (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await t.close();
  });

  afterEach(() => jest.restoreAllMocks());

  it('reports healthy when database, Redis and the bucket are up', async () => {
    const bucket = jest
      .spyOn(axios, 'get')
      .mockResolvedValue({ status: 200, data: { status: 'healthy' } });

    const res = await api(t, 'get', '/health').expect(200);

    expect(res.body.success).toBe(true);
    expect(data(res)).toMatchObject({
      status: 'healthy',
      services: {
        database: 'up',
        redis: 'up',
        bucket: 'up',
        application: 'up',
      },
    });
    expect(bucket).toHaveBeenCalledWith(
      `${process.env.BUCKET_URL}/health`,
      expect.objectContaining({ timeout: 3000 }),
    );
    expect(res.headers['x-request-id']).toBeTruthy();
  });

  it('reports unhealthy when the bucket answers but is not healthy', async () => {
    jest
      .spyOn(axios, 'get')
      .mockResolvedValue({ status: 200, data: { status: 'degraded' } });

    const res = await api(t, 'get', '/health').expect(200);

    expect(data(res)).toMatchObject({
      status: 'unhealthy',
      services: { bucket: 'down', database: 'up', redis: 'up' },
    });
  });

  it('reports unhealthy when the bucket is unreachable', async () => {
    jest.spyOn(axios, 'get').mockRejectedValue(new Error('ECONNREFUSED'));

    const res = await api(t, 'get', '/health').expect(200);

    expect(data(res).status).toBe('unhealthy');
    expect(data(res).services.bucket).toBe('down');
  });

  it('reports Redis down when PING fails', async () => {
    jest.spyOn(axios, 'get').mockResolvedValue({
      status: 200,
      data: { status: 'healthy' },
    });
    jest
      .spyOn(t.redis.getClient(), 'ping')
      .mockRejectedValueOnce(new Error('redis gone'));

    const res = await api(t, 'get', '/health').expect(200);

    expect(data(res)).toMatchObject({
      status: 'unhealthy',
      services: { redis: 'down', database: 'up' },
    });
  });
});
