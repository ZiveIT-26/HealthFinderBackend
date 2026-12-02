import { Controller, Get, UseGuards } from '@nestjs/common';
import { getISOWeek, getISOWeekYear } from 'date-fns';
import { AccessTokenAuthGuard } from '../../auth/access-token-auth.guard.js';
import { DbService } from '../../services/db/db.service.js';

@Controller('alert')
@UseGuards(AccessTokenAuthGuard)
export class AlertsController {
  constructor(private readonly dbService: DbService) {}

  @Get('disease')
  getCurrentDiseaseAlerts() {
    const now = new Date();
    const week = getISOWeek(now);
    const year = getISOWeekYear(now);

    return this.dbService.getAlertsForWeek(year, week);
  }
}
