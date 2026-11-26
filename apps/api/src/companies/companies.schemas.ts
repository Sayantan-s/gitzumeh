import { z } from 'zod';
import { dateSchema, idSchema } from '../common/schemas.js';

const dateRange = <
  T extends { startDate?: string | null; endDate?: string | null },
>(
  v: T,
) => !v.startDate || !v.endDate || v.startDate <= v.endDate;

const companyFields = z.strictObject({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(2000).nullable().optional(),
  startDate: dateSchema.nullable().optional(),
  endDate: dateSchema.nullable().optional(),
  isCurrent: z.boolean().optional(),
});

export const createCompanySchema = companyFields.refine(dateRange, {
  message: 'startDate must not be after endDate',
  path: ['endDate'],
});
export type CreateCompany = z.infer<typeof createCompanySchema>;

export const updateCompanySchema = companyFields
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update')
  .refine(dateRange, {
    message: 'startDate must not be after endDate',
    path: ['endDate'],
  });
export type UpdateCompany = z.infer<typeof updateCompanySchema>;

const validity = {
  validFrom: dateSchema.nullable().optional(),
  validTo: dateSchema.nullable().optional(),
};
const validRange = (v: {
  validFrom?: string | null;
  validTo?: string | null;
}) => !v.validFrom || !v.validTo || v.validFrom <= v.validTo;

export const mapAccountSchema = z
  .strictObject({ githubAccountId: idSchema, ...validity })
  .refine(validRange, {
    message: 'validFrom must not be after validTo',
    path: ['validTo'],
  });
export type MapAccount = z.infer<typeof mapAccountSchema>;

export const mapRepositorySchema = z
  .strictObject({ repositoryId: idSchema, ...validity })
  .refine(validRange, {
    message: 'validFrom must not be after validTo',
    path: ['validTo'],
  });
export type MapRepository = z.infer<typeof mapRepositorySchema>;
