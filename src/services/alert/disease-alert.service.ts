import {
  getISOWeek,
  getISOWeekYear,
  setISOWeek,
  subWeeks,
} from 'date-fns';
import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { DbService, type DiseaseAlert } from '../db/db.service.js';
import {
  parseWeeklyReport,
  type WeeklyHealthReport,
} from '../../parser/disease-report.parser.js';

const REPORTS_URL = 'https://www.uvzsr.sk/documents/d/uvz/';
const HIGH_INCREASE_THRESHOLD = 25;

@Injectable()
export class DiseaseAlertService implements OnApplicationBootstrap {
  private readonly logger = new Logger(DiseaseAlertService.name);
  private running = false;

  constructor(private dbService: DbService) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.runPeriodicTask();
  }

  @Cron(CronExpression.EVERY_WEEK)
  async runPeriodicTask(): Promise<void> {
    if (this.running) {
      this.logger.warn('Skipping scheduled run; previous run is still active');
      return;
    }

    this.running = true;
    try {
      await this.doWork();
    } catch (error) {
      this.logger.error(
        'Periodic task failed',
        error instanceof Error ? error.stack : String(error),
      );
    } finally {
      this.running = false;
    }
  }

  private async doWork(): Promise<void> {
    const newestReport = await this.fetchNewestReport();
    const { report_year: year, calendar_week: week } = newestReport.metadata;
    this.logger.log(`Loaded Košice health report for ${year}, week ${week}`);

    if (await this.dbService.alertsForWeekCalculated(year, week)) {
      this.logger.log(
        `Alerts for ${year}, week ${week} were already generated`,
      );
      return;
    }

    const alerts = this.generateAlerts(newestReport);
    await this.dbService.saveAlerts(year, week, alerts);
    this.logger.log(
      `Saved ${alerts.length} critical alert(s) for ${year}, week ${week}`,
    );
  }

  private async fetchNewestReport(): Promise<WeeklyHealthReport> {
    const now = new Date();
    const week = getISOWeek(now);
    const year = getISOWeekYear(now);

    for (let reportYear = year; reportYear >= year - 1; reportYear -= 1) {
      const startWeek = reportYear === year ? week : 53;

      for (let reportWeek = startWeek; reportWeek >= 1; reportWeek -= 1) {
        const sourceUrl = `${REPORTS_URL}aro-chpo-${reportWeek}-${reportYear}-pdf`;
        const response = await fetch(sourceUrl, {
          headers: { 'User-Agent': 'HealthFinder/1.0' },
          signal: AbortSignal.timeout(20_000),
        });

        if (response.status === 404) continue;
        if (!response.ok) {
          throw new Error(
            `Failed to fetch UVZ report (${reportYear}, week ${reportWeek}): HTTP ${response.status}`,
          );
        }

        const pdfData = new Uint8Array(await response.arrayBuffer());
        if (new TextDecoder().decode(pdfData.subarray(0, 4)) !== '%PDF')
          continue;

        try {
          return await parseWeeklyReport(
            pdfData,
            reportYear,
            reportWeek,
            sourceUrl,
          );
        } catch (error) {
          throw new Error(
            `Failed to parse UVZ report (${reportYear}, week ${reportWeek}): ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }
    }

    throw new Error('No valid weekly UVZ health report was found.');
  }

  private generateAlerts(report: WeeklyHealthReport): DiseaseAlert[] {
    const { report_year: year, calendar_week: week } = report.metadata;
    const currentWeek = { year, week };
    const previousWeek = getPreviousIsoWeek(year, week);
    const alerts: DiseaseAlert[] = [];

    for (const [indicatorId, indicator] of Object.entries(
      report.indicators,
    )) {
      for (const [districtId, district] of Object.entries(
        indicator.districts,
      )) {
        const percentageChange = district.comparison_percent;
        if (percentageChange <= HIGH_INCREASE_THRESHOLD) continue;

        const currentIncidence = district.total_incidence;
        alerts.push({
          alert_id: `${indicatorId}_${districtId}_${year}_${week}`,
          type: 'disease_incidence_increase',
          severity: 'high',
          geographic_area: district.name,
          indicator: indicator.name,
          measurements: {
            current_incidence: currentIncidence,
            percentage_change: percentageChange,
            unit: indicator.unit,
          },
          reporting_period: {
            previous_week: previousWeek,
            current_week: currentWeek,
          },
          threshold: {
            operator: '>',
            value: HIGH_INCREASE_THRESHOLD,
            unit: 'percent',
            policy: 'healthfinder_provisional',
          },
          source: 'UVZ_SR',
        });
      }
    }

    return alerts;
  }
}

export function getPreviousIsoWeek(
  year: number,
  week: number,
): { year: number; week: number } {
  const previousDate = subWeeks(setISOWeek(new Date(year, 0, 4), week), 1);

  return {
    year: getISOWeekYear(previousDate),
    week: getISOWeek(previousDate),
  };
}
