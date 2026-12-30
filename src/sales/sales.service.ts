import { isDeepStrictEqual } from 'node:util';
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { CreateSaleDto } from './create-sale.dto.js';
import type { Sale, SaleStatus } from './sale.js';
import { SalesRepository } from './sales.repository.js';

@Injectable()
export class SalesService {
  constructor(private readonly repository: SalesRepository) {}

  /** Guarda la venta una sola vez; el worker la registrará después en el sistema interno. */
  async receive(details: CreateSaleDto, correlationId: string): Promise<{ sale: Sale; isNew: boolean }> {
    const newSale = await this.repository.insertIfAbsent(details, correlationId);
    if (newSale) return { sale: newSale, isNew: true };

    const existingSale = await this.getByExternalId(details.externalId);
    if (!isDeepStrictEqual(existingSale.details, { ...details })) {
      throw new ConflictException(`La venta ${details.externalId} ya existe con un contenido distinto`);
    }
    return { sale: existingSale, isNew: false };
  }

  async getByExternalId(externalId: string): Promise<Sale> {
    const sale = await this.repository.findByExternalId(externalId);
    if (!sale) throw new NotFoundException(`No existe la venta ${externalId}`);
    return sale;
  }

  findByStatus(status: SaleStatus): Promise<Sale[]> {
    return this.repository.findByStatus(status);
  }
}
