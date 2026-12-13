import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module.js';
import { RestaurantTable } from '../tables/entities/restaurant-table.entity.js';
import { AdminFloorController } from './admin-floor.controller.js';
import { FloorService } from './floor.service.js';

@Module({
  imports: [AuthModule, TypeOrmModule.forFeature([RestaurantTable])],
  controllers: [AdminFloorController],
  providers: [FloorService],
})
export class FloorModule {}
