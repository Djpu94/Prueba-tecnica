import { applyDecorators } from '@nestjs/common';
import { ApiProperty } from '@nestjs/swagger';
import { IsISO4217CurrencyCode, IsISO8601, IsNumber, IsPositive, Matches, Max } from 'class-validator';

const MAX_AMOUNT = 999_999_999_999;
/** Letras, números y `_ . : -`: seguro en URLs y logs. */
const IDENTIFIER_PATTERN = /^[\w.:-]{1,100}$/;

const IsIdentifier = (description: string, example: string) =>
  applyDecorators(
    ApiProperty({ description, example, pattern: IDENTIFIER_PATTERN.source }),
    Matches(IDENTIFIER_PATTERN, { message: '$property debe tener entre 1 y 100 letras, números o _ . : -' }),
  );

export class CreateSaleDto {
  @IsIdentifier('Identificador único de la venta en el sistema externo; evita los duplicados', 'sale-2026-0001')
  externalId!: string;

  @IsIdentifier('Vendedor que compró la campaña', 'seller-42')
  sellerId!: string;

  @IsIdentifier('Campaña comprada', 'campaign-7')
  campaignId!: string;

  @ApiProperty({
    description: 'Importe con dos decimales como máximo',
    example: 1500.5,
    minimum: 0,
    exclusiveMinimum: true,
    maximum: MAX_AMOUNT,
  })
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  @Max(MAX_AMOUNT)
  amount!: number;

  @ApiProperty({ description: 'Moneda en código ISO 4217', example: 'USD' })
  @IsISO4217CurrencyCode()
  currency!: string;

  @ApiProperty({ description: 'Fecha de la venta en formato ISO 8601', example: '2026-12-30T10:00:00Z' })
  @IsISO8601({ strict: true })
  soldAt!: string;
}
