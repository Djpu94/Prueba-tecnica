import { ApiProperty } from '@nestjs/swagger';

/** Formato de error de NestJS; existe solo para documentarlo. */
export class ErrorResponseDto {
  @ApiProperty({ example: 400 })
  statusCode!: number;

  @ApiProperty({
    description: 'Un texto o, en errores de validación, una lista con el detalle por campo',
    oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }],
    example: ['amount must be a positive number'],
  })
  message!: string | string[];

  @ApiProperty({ required: false, example: 'Bad Request' })
  error?: string;
}
