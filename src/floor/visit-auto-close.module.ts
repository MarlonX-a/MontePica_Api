import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ParticipantsModule } from '../participants/participants.module.js';
import { Settlement } from '../settlements/entities/settlement.entity.js';
import { VisitAutoCloseService } from './visit-auto-close.service.js';

@Module({
  imports: [ParticipantsModule, TypeOrmModule.forFeature([Settlement])],
  providers: [VisitAutoCloseService],
  exports: [VisitAutoCloseService],
})
export class VisitAutoCloseModule {}
