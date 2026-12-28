import * as bcrypt from 'bcrypt';
import { AppDataSource } from './data-source.js';
import { Branch, Doctor, DoctorSession, User } from './entities/index.js';
import { SessionStatus, UserRole } from './enums.js';

function formatDate(date: Date): string {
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

      const existingBranches = await branchRepo.count();
      if (existingBranches > 0) {
        return;
      }

      const central = await branchRepo.save(
        branchRepo.create({
          name: 'Central Clinic',
          address: '120 Lakeview Ave',
        }),
      );

      const northside = await branchRepo.save(
        branchRepo.create({
          name: 'Northside Clinic',
          address: '45 Oakridge Rd',
        }),
      );

      const passwordHash = await bcrypt.hash('DemoPass123!', 10);

      await userRepo.save([
        userRepo.create({
          name: 'Amina Rahman',
          phone: '+8801700000001',
          passwordHash,
          role: UserRole.PATIENT,
          branchId: null,
        }),
        userRepo.create({
          name: 'Tariq Hasan',
          phone: '+8801700000002',
          passwordHash,
          role: UserRole.PATIENT,
          branchId: null,
        }),
        userRepo.create({
          name: 'Nadia Karim',
          phone: '+8801700000003',
          passwordHash,
          role: UserRole.RECEPTIONIST,
          branchId: central.id,
        }),
      ]);

      const drFarhanUser = await userRepo.save(
        userRepo.create({
          name: 'Dr. Farhan Chowdhury',
          phone: '+8801700000004',
          passwordHash,
          role: UserRole.DOCTOR,
          branchId: central.id,
        }),
      );

      const drSamiraUser = await userRepo.save(
        userRepo.create({
          name: 'Dr. Samira Ahmed',
          phone: '+8801700000005',
          passwordHash,
          role: UserRole.DOCTOR,
          branchId: northside.id,
        }),
      );

      const drFarhan = await doctorRepo.save(
        doctorRepo.create({
          userId: drFarhanUser.id,
          specialty: 'Cardiology',
        }),
      );

      const drSamira = await doctorRepo.save(
        doctorRepo.create({
          userId: drSamiraUser.id,
          specialty: 'Pediatrics',
        }),
      );

      const today = formatDate(new Date());
      const tomorrowDate = new Date();
      tomorrowDate.setDate(tomorrowDate.getDate() + 1);
      const tomorrow = formatDate(tomorrowDate);

      await sessionRepo.save([
        sessionRepo.create({
          doctorId: drFarhan.id,
          branchId: central.id,
          sessionDate: today,
          startTime: '09:00:00',
          endTime: '12:00:00',
          slotMinutes: 15,
          status: SessionStatus.SCHEDULED,
          delayMinutes: 0,
        }),
        sessionRepo.create({
          doctorId: drSamira.id,
          branchId: northside.id,
          sessionDate: today,
          startTime: '14:00:00',
          endTime: '17:00:00',
          slotMinutes: 15,
          status: SessionStatus.SCHEDULED,
          delayMinutes: 0,
        }),
        sessionRepo.create({
          doctorId: drFarhan.id,
          branchId: central.id,
          sessionDate: tomorrow,
          startTime: '09:00:00',
          endTime: '12:00:00',
          slotMinutes: 15,
          status: SessionStatus.SCHEDULED,
          delayMinutes: 0,
        }),
      ]);
    });
  } finally {
    await AppDataSource.destroy();
  }
}

await seed();
