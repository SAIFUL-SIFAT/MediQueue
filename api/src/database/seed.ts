import * as bcrypt from 'bcrypt';
import { AppDataSource } from './data-source.js';
import { Branch, Doctor, DoctorSession, User } from './entities/index.js';
import { SessionStatus, UserRole } from './enums.js';

function getDhakaToday(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka',
  }).format(new Date());
}

function addDays(dateStr: string, days: number): string {
  const [year, month, day] = dateStr.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return date.toISOString().slice(0, 10);
}

async function seed(): Promise<void> {
  await AppDataSource.initialize();

  try {
    await AppDataSource.transaction(async (manager) => {
      const branchRepo = manager.getRepository(Branch);
      const userRepo = manager.getRepository(User);
      const doctorRepo = manager.getRepository(Doctor);
      const sessionRepo = manager.getRepository(DoctorSession);

      let central = await branchRepo.findOne({
        where: { name: 'Central Clinic' },
      });
      if (!central) {
        central = await branchRepo.save(
          branchRepo.create({
            name: 'Central Clinic',
            address: '120 Lakeview Ave',
          }),
        );
      }

      let northside = await branchRepo.findOne({
        where: { name: 'Northside Clinic' },
      });
      if (!northside) {
        northside = await branchRepo.save(
          branchRepo.create({
            name: 'Northside Clinic',
            address: '45 Oakridge Rd',
          }),
        );
      }

      const passwordHash = await bcrypt.hash('DemoPass123!', 10);

      const ensureUser = async (
        name: string,
        phone: string,
        role: UserRole,
        branchId: string | null,
      ): Promise<User> => {
        const existing = await userRepo.findOne({ where: { phone } });
        if (existing) return existing;
        return userRepo.save(
          userRepo.create({ name, phone, passwordHash, role, branchId }),
        );
      };

      await ensureUser('Amina Rahman', '+8801700000001', UserRole.PATIENT, null);
      await ensureUser('Tariq Hasan', '+8801700000002', UserRole.PATIENT, null);
      await ensureUser(
        'Nadia Karim',
        '+8801700000003',
        UserRole.RECEPTIONIST,
        central.id,
      );
      await ensureUser(
        'Rina Akter',
        '+8801700000006',
        UserRole.RECEPTIONIST,
        northside.id,
      );

      const drFarhanUser = await ensureUser(
        'Dr. Farhan Chowdhury',
        '+8801700000004',
        UserRole.DOCTOR,
        central.id,
      );
      const drSamiraUser = await ensureUser(
        'Dr. Samira Ahmed',
        '+8801700000005',
        UserRole.DOCTOR,
        northside.id,
      );

      let drFarhan = await doctorRepo.findOne({
        where: { userId: drFarhanUser.id },
      });
      if (!drFarhan) {
        drFarhan = await doctorRepo.save(
          doctorRepo.create({
            userId: drFarhanUser.id,
            specialty: 'Cardiology',
          }),
        );
      }

      let drSamira = await doctorRepo.findOne({
        where: { userId: drSamiraUser.id },
      });
      if (!drSamira) {
        drSamira = await doctorRepo.save(
          doctorRepo.create({
            userId: drSamiraUser.id,
            specialty: 'Pediatrics',
          }),
        );
      }

      const today = getDhakaToday();
      for (let dayOffset = 0; dayOffset < 7; dayOffset += 1) {
        const sessionDate = addDays(today, dayOffset);

        const existingFarhan = await sessionRepo.findOne({
          where: {
            doctorId: drFarhan.id,
            branchId: central.id,
            sessionDate,
            startTime: '09:00:00',
          },
        });
        if (!existingFarhan) {
          await sessionRepo.save(
            sessionRepo.create({
              doctorId: drFarhan.id,
              branchId: central.id,
              sessionDate,
              startTime: '09:00:00',
              endTime: '12:00:00',
              slotMinutes: 15,
              status: SessionStatus.SCHEDULED,
              delayMinutes: 0,
            }),
          );
        }

        const existingSamira = await sessionRepo.findOne({
          where: {
            doctorId: drSamira.id,
            branchId: northside.id,
            sessionDate,
            startTime: '14:00:00',
          },
        });
        if (!existingSamira) {
          await sessionRepo.save(
            sessionRepo.create({
              doctorId: drSamira.id,
              branchId: northside.id,
              sessionDate,
              startTime: '14:00:00',
              endTime: '17:00:00',
              slotMinutes: 15,
              status: SessionStatus.SCHEDULED,
              delayMinutes: 0,
            }),
          );
        }
      }
    });
  } finally {
    await AppDataSource.destroy();
  }
}

await seed();
