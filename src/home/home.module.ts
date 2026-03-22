import { Module } from '@nestjs/common';
import { HomeController } from './home.controller.js';
import { HomeService } from './home.service.js';
import { BehavioralModule } from '../behavioral/behavioral.module.js';
import { VelocityModule } from '../velocity/velocity.module.js';

@Module({
  imports: [BehavioralModule, VelocityModule],
  controllers: [HomeController],
  providers: [HomeService],
  exports: [HomeService],
})
export class HomeModule {}
