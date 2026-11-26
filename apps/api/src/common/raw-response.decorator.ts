import { SetMetadata } from '@nestjs/common';

export const RAW_RESPONSE = 'devtrack:raw-response';

/** Skip the success envelope (redirects, webhooks, file downloads). */
export const RawResponse = () => SetMetadata(RAW_RESPONSE, true);
