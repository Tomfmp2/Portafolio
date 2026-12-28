/**
 * The brakes of a car, billed as the project does it (GenerateInvoiceCommand):
 * hours of the diagnosis at the rate of the service, plus the parts, plus tax.
 * The prices are the ones its database starts with.
 */
const BRAKES = { hours: 3, perHour: 52_000, pads: 160_000 };
const TAX = 0.19;

export const TOTAL = Math.round((BRAKES.hours * BRAKES.perHour + BRAKES.pads) * (1 + TAX));
