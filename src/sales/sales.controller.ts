import { Body, Controller, Get, Headers, HttpStatus, Param, ParseEnumPipe, Post, Query, Res } from '@nestjs/common';
import {
  ApiAcceptedResponse, ApiBadRequestResponse, ApiConflictResponse, ApiHeader, ApiInternalServerErrorResponse,
  ApiNotFoundResponse, ApiOkResponse, ApiOperation, ApiParam, ApiQuery, ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { CORRELATION_ID_HEADER } from '../common/correlation-id.middleware.js';
import { ErrorResponseDto } from '../common/error-response.dto.js';
import { CreateSaleDto } from './create-sale.dto.js';
import { PublicSaleDto, Sale, SaleStatus } from './sale.js';
import { SalesService } from './sales.service.js';

const toPublicView = ({ externalId, status, createdAt, updatedAt }: Sale): PublicSaleDto =>
  ({ externalId, status, createdAt, updatedAt });

@ApiTags('Ventas')
@ApiInternalServerErrorResponse({ description: 'Error inesperado; es seguro reintentar', type: ErrorResponseDto })
@Controller('sales')
export class SalesController {
  constructor(private readonly service: SalesService) {}

  @Post()
  @ApiOperation({
    summary: 'Recibir una venta',
    description: 'Guarda la venta para registrarla después. Repetir la misma llamada no crea otra venta.',
  })
  @ApiHeader({ name: CORRELATION_ID_HEADER, description: 'Opcional; se genera si falta', required: false })
  @ApiAcceptedResponse({ description: 'Venta nueva: guardada y pendiente de registro', type: PublicSaleDto })
  @ApiOkResponse({ description: 'Venta ya recibida: devuelve su estado actual', type: PublicSaleDto })
  @ApiBadRequestResponse({ description: 'Contenido inválido; no se guarda', type: ErrorResponseDto })
  @ApiConflictResponse({ description: 'El identificador ya existe con otro contenido', type: ErrorResponseDto })
  async receive(
    @Body() details: CreateSaleDto,
    @Headers(CORRELATION_ID_HEADER) correlationId: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<PublicSaleDto> {
    const { sale, isNew } = await this.service.receive(details, correlationId);
    response.status(isNew ? HttpStatus.ACCEPTED : HttpStatus.OK);
    return toPublicView(sale);
  }

  @Get()
  @ApiOperation({
    summary: 'Listar ventas por estado (uso interno)',
    description: 'Devuelve hasta 100 ventas, las más recientes primero. Con `FAILED`, las que requieren revisión.',
  })
  @ApiQuery({ name: 'status', enum: SaleStatus, enumName: 'SaleStatus', example: SaleStatus.Failed })
  @ApiOkResponse({ description: 'Ventas en ese estado', type: [Sale] })
  @ApiBadRequestResponse({ description: 'Estado ausente o desconocido', type: ErrorResponseDto })
  findByStatus(@Query('status', new ParseEnumPipe(SaleStatus)) status: SaleStatus): Promise<Sale[]> {
    return this.service.findByStatus(status);
  }

  @Get(':externalId')
  @ApiOperation({ summary: 'Consultar el estado de una venta' })
  @ApiParam({ name: 'externalId', description: 'Identificador del sistema externo', example: 'sale-2026-0001' })
  @ApiOkResponse({ description: 'Estado actual de la venta', type: PublicSaleDto })
  @ApiNotFoundResponse({ description: 'No existe una venta con ese identificador', type: ErrorResponseDto })
  async getStatus(@Param('externalId') externalId: string): Promise<PublicSaleDto> {
    return toPublicView(await this.service.getByExternalId(externalId));
  }
}
