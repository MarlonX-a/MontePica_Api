import { ApiProperty } from '@nestjs/swagger';

export class FinanceTopProductDto {
  @ApiProperty({ format: 'uuid' })
  productId: string;
  @ApiProperty()
  name: string;
  @ApiProperty()
  quantity: number;
  @ApiProperty()
  revenueCents: number;
}
