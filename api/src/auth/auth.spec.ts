import {
  ConflictException,
  ExecutionContext,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import type { Repository } from 'typeorm';
import { User } from '../database/entities/user.entity.js';
import { UserRole } from '../database/enums.js';
import { AuthService } from './auth.service.js';
import { AUTH_COOKIE_NAME, type AuthUser } from './auth.types.js';
import { JwtAuthGuard } from './guards/jwt-auth.guard.js';
import { RolesGuard } from './guards/roles.guard.js';

function makeExecutionContext(
  cookies: Record<string, string | undefined>,
  user?: AuthUser,
): ExecutionContext {
  const request = { cookies, user };
  return {
    switchToHttp: () => ({
      getRequest: () => request,
    }),
    getHandler: () => (() => undefined),
    getClass: () => class Dummy {},
  } as unknown as ExecutionContext;
}

describe('AuthService, JwtAuthGuard, and RolesGuard', () => {
  const jwtSecret = 'test-secret-key';
  const jwtService = new JwtService({
    secret: jwtSecret,
    signOptions: { expiresIn: '1h' },
  });
  const configService = {
    get: <T>(key: string, defaultValue?: T): T =>
      (key === 'NODE_ENV' ? 'test' : defaultValue) as T,
    getOrThrow: (key: string): string => {
      if (key === 'JWT_SECRET') return jwtSecret;
      throw new Error(`Missing ${key}`);
    },
  } as unknown as ConfigService;

  it('registers a patient with hashed password and rejects duplicate phone', async () => {
    const store: User[] = [];
    const userRepo = {
      findOne: async ({ where }: { where: { phone?: string; id?: string } }) =>
        store.find(
          (u) =>
            (where.phone && u.phone === where.phone) ||
            (where.id && u.id === where.id),
        ) ?? null,
      create: (data: Partial<User>) => ({ ...data }) as User,
      save: async (entity: User) => {
        entity.id = 'user-1';
        store.push(entity);
        return entity;
      },
    } as unknown as Repository<User>;

    const service = new AuthService(userRepo, jwtService, configService);
    const result = await service.register({
      name: 'Amina Rahman',
      phone: '+8801700000099',
      password: 'Password123!',
    });

    expect(result.user.role).toBe(UserRole.PATIENT);
    expect(result.token).toBeTruthy();
    expect(store[0].passwordHash).not.toBe('Password123!');
    expect(await bcrypt.compare('Password123!', store[0].passwordHash)).toBe(
      true,
    );

    await expect(
      service.register({
        name: 'Amina Rahman',
        phone: '+8801700000099',
        password: 'Password123!',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('logs in valid user and rejects wrong password', async () => {
    const passwordHash = await bcrypt.hash('DemoPass123!', 10);
    const existing: User = {
      id: 'user-2',
      name: 'Nadia Karim',
      phone: '+8801700000003',
      passwordHash,
      role: UserRole.RECEPTIONIST,
      branchId: 'branch-1',
      branch: null,
    };

    const userRepo = {
      findOne: async ({ where }: { where: { phone?: string; id?: string } }) =>
        (where.phone === existing.phone || where.id === existing.id)
          ? existing
          : null,
    } as unknown as Repository<User>;

    const service = new AuthService(userRepo, jwtService, configService);

    const ok = await service.login({
      phone: existing.phone,
      password: 'DemoPass123!',
    });
    expect(ok.user.role).toBe(UserRole.RECEPTIONIST);
    expect(ok.token).toBeTruthy();

    await expect(
      service.login({ phone: existing.phone, password: 'wrong' }),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('JwtAuthGuard rejects missing/invalid cookie and accepts valid cookie', async () => {
    const user: AuthUser = {
      id: 'user-3',
      name: 'Dr. Farhan',
      phone: '+8801700000004',
      role: UserRole.DOCTOR,
      branchId: 'branch-1',
    };
    const authService = {
      findById: async (id: string) => (id === user.id ? user : null),
    } as unknown as AuthService;

    const guard = new JwtAuthGuard(jwtService, configService, authService);

    await expect(
      guard.canActivate(makeExecutionContext({})),
    ).rejects.toThrow(UnauthorizedException);

    await expect(
      guard.canActivate(
        makeExecutionContext({ [AUTH_COOKIE_NAME]: 'invalid.jwt.token' }),
      ),
    ).rejects.toThrow(UnauthorizedException);

    const validToken = await jwtService.signAsync({
      sub: user.id,
      role: user.role,
      branchId: user.branchId,
    });
    const ctx = makeExecutionContext({ [AUTH_COOKIE_NAME]: validToken });
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(
      (ctx.switchToHttp().getRequest() as { user?: AuthUser }).user,
    ).toEqual(user);
  });

  it('RolesGuard enforces required roles', () => {
    const patient: AuthUser = {
      id: 'p-1',
      name: 'Patient',
      phone: '+8801700000001',
      role: UserRole.PATIENT,
      branchId: null,
    };

    const reflector = {
      getAllAndOverride: () => [UserRole.DOCTOR],
    } as unknown as Reflector;
    const guard = new RolesGuard(reflector);

    expect(() =>
      guard.canActivate(makeExecutionContext({}, patient)),
    ).toThrow(ForbiddenException);

    const doctor: AuthUser = { ...patient, role: UserRole.DOCTOR };
    expect(guard.canActivate(makeExecutionContext({}, doctor))).toBe(true);

    const openReflector = {
      getAllAndOverride: () => undefined,
    } as unknown as Reflector;
    const openGuard = new RolesGuard(openReflector);
    expect(openGuard.canActivate(makeExecutionContext({}, patient))).toBe(true);
  });
});
