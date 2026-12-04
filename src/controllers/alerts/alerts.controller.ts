import { Controller, Get, UseGuards } from '@nestjs/common';
import { getISOWeek, getISOWeekYear } from 'date-fns';
import { AccessTokenAuthGuard } from '../../auth/access-token-auth.guard.js';
import { getPreviousIsoWeek } from '../../services/alert/disease-alert.service.js';
import { DbService } from '../../services/db/db.service.js';

@Controller('alert')
@UseGuards(AccessTokenAuthGuard)
export class AlertsController {
  constructor(private readonly dbService: DbService) {}

  @Get('disease')
  async getCurrentDiseaseAlerts() {
    const now = new Date();
    const week = getISOWeek(now);
    const year = getISOWeekYear(now);
    const previousWeek = getPreviousIsoWeek(year, week);

    const [currentAlerts, previousAlerts] = await Promise.all([
      this.dbService.getAlertsForWeek(year, week),
      this.dbService.getAlertsForWeek(previousWeek.year, previousWeek.week),
    ]);

    return [...currentAlerts, ...previousAlerts];
  }
}
