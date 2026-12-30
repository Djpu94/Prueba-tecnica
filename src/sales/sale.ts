import { ApiProperty, PickType } from '@nestjs/swagger';
import { CreateSaleDto } from './create-sale.dto.js';

export enum SaleStatus {
  Pending = 'PENDING',
  Processing = 'PROCESSING',
  Registered = 'REGISTERED',
  Failed = 'FAILED',
}

export class Sale {
  @ApiProperty({ description: 'Identificador interno', format: 'uuid' })
  id!: string;

  @ApiProperty({ description: 'Identificador de la venta en el sistema externo', example: 'sale-2026-0001' })
  externalId!: string;

  @ApiProperty({ description: 'Contenido recibido' })
  details!: CreateSaleDto;

  @ApiProperty({ description: 'Estado del registro', enum: SaleStatus, enumName: 'SaleStatus' })
  status!: SaleStatus;

  @ApiProperty({ description: 'Intentos de registro realizados', example: 10 })
  attempts!: number;

  @ApiProperty({ description: 'Motivo del último fallo', type: String, nullable: true, example: 'Error: HTTP 503' })
  lastError!: string | null;

  @ApiProperty({ description: 'Identificador asignado por el sistema interno', type: String, nullable: true })
  registrationId!: string | null;

  @ApiProperty({ description: 'Identificador para seguir la venta en los logs' })
  correlationId!: string;

  @ApiProperty({ description: 'Fecha de recepción' })
  createdAt!: Date;

  @ApiProperty({ description: 'Fecha del último cambio' })
  updatedAt!: Date;
}

/** Vista para el sistema externo: omite el identificador interno y los detalles de los fallos. */
export class PublicSaleDto extends PickType(Sale, ['externalId', 'status', 'createdAt', 'updatedAt']) {}
