import { Module } from '@nestjs/common';
import { VelocityService } from './velocity.service.js';
import { VelocityController } from './velocity.controller.js';

@Module({
  controllers: [VelocityController],
  providers: [VelocityService],
  exports: [VelocityService],
})
export class VelocityModule {}
