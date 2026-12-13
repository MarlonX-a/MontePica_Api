import {
  Check,
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  type Relation,
} from 'typeorm';
import { User } from '../../users/entities/user.entity.js';

@Entity('gasto')
@Index('ix_gasto_fecha', ['fecha', 'categoria'])
@Check(
  'ck_gasto_categoria',
  "((categoria)::text = ANY ((ARRAY['insumos'::character varying, 'sueldos'::character varying, 'servicios'::character varying, 'arriendo'::character varying, 'mantenimiento'::character varying, 'otros'::character varying])::text[]))",
)
@Check(
  'ck_gasto_monto',
  "((monto_ctvs >= 1) AND (monto_ctvs <= '9007199254740991'::bigint))",
)
@Check(
  'ck_gasto_descripcion',
  '((descripcion IS NULL) OR ((length(TRIM(BOTH FROM descripcion)) >= 1) AND (length(TRIM(BOTH FROM descripcion)) <= 500)))',
)
@Check(
  'ck_gasto_anulacion',
  '(((anulado_en IS NULL) AND (anulado_por IS NULL) AND (motivo_anulacion IS NULL)) OR ((anulado_en IS NOT NULL) AND (anulado_por IS NOT NULL) AND (motivo_anulacion IS NOT NULL) AND ((length(TRIM(BOTH FROM motivo_anulacion)) >= 1) AND (length(TRIM(BOTH FROM motivo_anulacion)) <= 500))))',
)
export class Expense {
  @PrimaryGeneratedColumn('uuid', {
    name: 'id_gasto',
    primaryKeyConstraintName: 'pk_gasto',
  })
  id_gasto!: string;
  @Column({
    name: 'categoria',
    type: 'character varying',
    nullable: false,
    length: 20,
  })
  categoria!: string;
  @Column({ name: 'monto_ctvs', type: 'bigint', nullable: false })
  monto_ctvs!: string;
  @Column({ name: 'fecha', type: 'date', nullable: false })
  fecha!: string;
  @Column({
    name: 'descripcion',
    type: 'character varying',
    nullable: true,
    length: 500,
  })
  descripcion!: string | null;
  @Column({ name: 'registrado_por', type: 'uuid', nullable: false })
  registrado_por!: string;
  @Column({
    name: 'creado_en',
    type: 'timestamp with time zone',
    nullable: false,
    default: () => 'clock_timestamp()',
  })
  creado_en!: Date;
  @Column({
    name: 'anulado_en',
    type: 'timestamp with time zone',
    nullable: true,
  })
  anulado_en!: Date | null;
  @Column({ name: 'anulado_por', type: 'uuid', nullable: true })
  anulado_por!: string | null;
  @Column({
    name: 'motivo_anulacion',
    type: 'character varying',
    nullable: true,
    length: 500,
  })
  motivo_anulacion!: string | null;
  @ManyToOne(() => User, {
    nullable: false,
    onDelete: 'RESTRICT',
    onUpdate: 'NO ACTION',
  })
  @JoinColumn([
    {
      name: 'registrado_por',
      referencedColumnName: 'id',
      foreignKeyConstraintName: 'fk_gasto_registrado_por',
    },
  ])
  recordedBy?: Relation<User>;
  @ManyToOne(() => User, {
    nullable: true,
    onDelete: 'RESTRICT',
    onUpdate: 'NO ACTION',
  })
  @JoinColumn([
    {
      name: 'anulado_por',
      referencedColumnName: 'id',
      foreignKeyConstraintName: 'fk_gasto_anulado_por',
    },
  ])
  voidedBy?: Relation<User>;
}
