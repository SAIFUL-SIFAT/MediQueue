import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import type { CookieOptions } from 'express';
import { Repository } from 'typeorm';
import { User } from '../database/entities/user.entity.js';
import { UserRole } from '../database/enums.js';
import type { AuthUser, JwtPayload } from './auth.types.js';
import { LoginDto } from './dto/login.dto.js';
import { RegisterDto } from './dto/register.dto.js';

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {}

  async register(dto: RegisterDto): Promise<{ user: AuthUser; token: string }> {
    const existing = await this.userRepo.findOne({
      where: { phone: dto.phone },
    });
    if (existing) {
      throw new ConflictException('Phone number already registered');
    }

    const passwordHash = await bcrypt.hash(dto.password, 10);
    const created = await this.userRepo.save(
      this.userRepo.create({
        name: dto.name,
        phone: dto.phone,
        passwordHash,
        role: UserRole.PATIENT,
        branchId: null,
      }),
    );

    const user = this.toAuthUser(created);
    const token = await this.signToken(user);
    return { user, token };
  }

  async login(dto: LoginDto): Promise<{ user: AuthUser; token: string }> {
    const found = await this.userRepo.findOne({
      where: { phone: dto.phone },
    });
    if (!found) {
      throw new UnauthorizedException('Invalid phone or password');
    }

    const valid = await bcrypt.compare(dto.password, found.passwordHash);
    if (!valid) {
      throw new UnauthorizedException('Invalid phone or password');
    }

    const user = this.toAuthUser(found);
    const token = await this.signToken(user);
    return { user, token };
  }

  async findById(id: string): Promise<AuthUser | null> {
    const found = await this.userRepo.findOne({ where: { id } });
    return found ? this.toAuthUser(found) : null;
  }

  cookieOptions(): CookieOptions {
    const isProd = this.configService.get<string>('NODE_ENV') === 'production';
    return {
      httpOnly: true,
      sameSite: 'lax',
      secure: isProd,
      path: '/',
      maxAge: 24 * 60 * 60 * 1000,
    };
  }

  private async signToken(user: AuthUser): Promise<string> {
    const payload: JwtPayload = {
      sub: user.id,
      role: user.role,
      branchId: user.branchId,
    };
    return this.jwtService.signAsync(payload);
  }

  private toAuthUser(user: User): AuthUser {
    return {
      id: user.id,
      name: user.name,
      phone: user.phone,
      role: user.role,
      branchId: user.branchId,
    };
  }
}
