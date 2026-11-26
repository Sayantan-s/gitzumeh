import { createObserveModule } from '@nestjs/observe';

// One call shared by AppModule, WorkerModule and the entrypoints.
export const { ObserveModule, ObserveInstrument } = createObserveModule();

export const observeOptions = (serviceId: string) => ({
  enabled:
    process.env.NODE_ENV === 'production' &&
    Boolean(process.env.OBSERVE_APP_KEY),
  appKey: process.env.OBSERVE_APP_KEY ?? '',
  appSecret: process.env.OBSERVE_APP_SECRET ?? '',
  serviceId,
  http: { ignore: ['/health/live', '/health/ready'] },
});
