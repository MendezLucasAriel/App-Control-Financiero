import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Trash2, Save, Plus, Loader2 } from 'lucide-react';
import {
  ModalShell,
  SegmentedControl,
  primaryButtonClass,
  secondaryButtonClass,
  ErrorBox
} from '../../common/ui';
import { DEFAULT_CATEGORY_COLOR, RISK_LEVELS } from '../labels';
import {
  fetchCarteraCategories,
  createCarteraCategory,
  updateCarteraCategory,
  deleteCarteraCategory,
  fetchCarteraStrategyRoles,
  createCarteraStrategyRole,
  updateCarteraStrategyRole,
  deleteCarteraStrategyRole
} from '../../../services/api';

const compactFieldClass =
  'bg-slate-950 border border-slate-700 rounded-xl px-2.5 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/40';

const BEHAVIOR_OPTIONS = [
  { value: 'structural', label: 'Estructural' },
  { value: 'tactical', label: 'Táctico' },
  { value: 'discarded', label: 'Descartado' }
];

function CategoryRow({ category, topBlocks, roles, isChild, onUpdated, onDeleted, onError }) {
  const [name, setName] = useState(category.name);
  const [color, setColor] = useState(category.color || DEFAULT_CATEGORY_COLOR);
  const [roleGroup, setRoleGroup] = useState(category.role_group || 'risk');
  const [defaultRiskLevel, setDefaultRiskLevel] = useState(category.default_risk_level || '');
  const [parentId, setParentId] = useState(category.parent_id ? String(category.parent_id) : '');
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const hasChanges =
    name.trim() !== category.name ||
    color !== (category.color || DEFAULT_CATEGORY_COLOR) ||
    (!isChild && roleGroup !== (category.role_group || 'risk')) ||
    (!isChild && (defaultRiskLevel || '') !== (category.default_risk_level || '')) ||
    (parentId || '') !== (category.parent_id ? String(category.parent_id) : '');

  const handleSave = async () => {
    if (!name.trim()) {
      onError('El nombre del bloque no puede estar vacío.');
      return;
    }
    setSaving(true);
    onError(null);
    try {
      const payload = {
        name: name.trim(),
        color,
        parent_id: parentId ? Number(parentId) : null
      };
      if (!parentId) {
        payload.role_group = roleGroup;
        payload.default_risk_level = defaultRiskLevel || null;
      }
      const res = await updateCarteraCategory(category.id, payload);
      if (res.success) {
        onUpdated();
      } else {
        onError(res.error || 'Error al actualizar el bloque.');
      }
    } catch (err) {
      onError(err.message || 'Error de conexión.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!window.confirm('¿Eliminar este bloque? Los activos asociados quedarán sin clasificar.')) {
      return;
    }
    setDeleting(true);
    onError(null);
    try {
      const res = await deleteCarteraCategory(category.id);
      if (res.success) {
        onDeleted();
      } else {
        onError(res.error || 'Error al eliminar el bloque.');
      }
    } catch (err) {
      onError(err.message || 'Error de conexión.');
    } finally {
      setDeleting(false);
    }
  };

  const availableParents = topBlocks.filter((b) => b.id !== category.id);

  return (
    <div
      className={`flex flex-wrap sm:flex-nowrap items-center gap-2 p-2 rounded-xl border ${
        isChild
          ? 'ml-6 bg-slate-900/70 border-slate-800'
          : 'bg-slate-800/40 border-slate-700/60'
      }`}
    >
      <input
        type="color"
        value={color}
        onChange={(e) => setColor(e.target.value)}
        className="w-7 h-7 rounded-lg cursor-pointer bg-transparent border-0 p-0 shrink-0"
        title="Color del bloque"
      />
      <input
        type="text"
        value={name}
        onChange={(e) => setName(e.target.value)}
        className={`${compactFieldClass} flex-1 min-w-0`}
        placeholder="Nombre"
        maxLength={40}
      />
      {!parentId ? (
        <>
          <select
            value={roleGroup}
            onChange={(e) => setRoleGroup(e.target.value)}
            className={`${compactFieldClass} w-32 shrink-0`}
            title="Rol estratégico"
          >
            {roles.map((r) => (
              <option key={r.slug} value={r.slug}>{r.name}</option>
            ))}
          </select>
          <select
            value={defaultRiskLevel}
            onChange={(e) => setDefaultRiskLevel(e.target.value)}
            className={`${compactFieldClass} w-28 shrink-0`}
            title="Riesgo default del bloque (heredado por sus activos)"
          >
            <option value="">Riesgo: —</option>
            {RISK_LEVELS.map((rl) => (
              <option key={rl.value} value={rl.value}>{rl.label}</option>
            ))}
          </select>
        </>
      ) : (
        <select
          value={parentId}
          onChange={(e) => setParentId(e.target.value)}
          className={`${compactFieldClass} w-36 shrink-0`}
          title="Bloque padre"
        >
          <option value="">Nivel 1 (raíz)</option>
          {availableParents.map((p) => (
            <option key={p.id} value={p.id}>↳ {p.name}</option>
          ))}
        </select>
      )}
      <span className="text-[11px] text-slate-400 whitespace-nowrap px-1">
        {category.asset_count ?? 0} {category.asset_count === 1 ? 'activo' : 'activos'}
      </span>
      <button
        type="button"
        onClick={handleSave}
        disabled={!hasChanges || saving || !name.trim()}
        className="p-1.5 rounded-lg text-slate-400 hover:text-emerald-400 hover:bg-slate-700/60 transition disabled:opacity-30 disabled:hover:text-slate-400 disabled:hover:bg-transparent"
        title="Guardar cambios"
      >
        {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
      </button>
      <button
        type="button"
        onClick={handleDelete}
        disabled={deleting}
        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-slate-700/60 transition disabled:opacity-30"
        title="Eliminar bloque"
      >
        {deleting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
      </button>
    </div>
  );
}

function RoleRow({ role, allRoles, profileId, onUpdated, onDeleted, onError }) {
  const [name, setName] = useState(role.name);
  const [color, setColor] = useState(role.color || '#3b82f6');
  const [behavior, setBehavior] = useState(role.behavior || 'structural');
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const hasChanges =
    name.trim() !== role.name ||
    color !== (role.color || '#3b82f6') ||
    behavior !== (role.behavior || 'structural');

  const handleSave = async () => {
    if (!name.trim()) {
      onError('El nombre del rol no puede estar vacío.');
      return;
    }
    setSaving(true);
    onError(null);
    try {
      const res = await updateCarteraStrategyRole(role.id, {
        name: name.trim(),
        color,
        behavior,
        ...(profileId ? { profile_id: profileId } : {})
      });
      if (res.success) {
        onUpdated();
      } else {
        onError(res.error || 'Error al actualizar el rol.');
      }
    } catch (err) {
      onError(err.message || 'Error de conexión.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (role.is_virtual) {
      onError('Guardá o creá un rol personalizado antes de eliminar roles base.');
      return;
    }
    const fallbackRole = allRoles.find((r) => r.slug !== role.slug && r.behavior === 'structural')
      || allRoles.find((r) => r.slug !== role.slug);
    const hasBlocks = (role.category_count || 0) > 0;
    const msg = hasBlocks && fallbackRole
      ? `Hay ${role.category_count} bloque(s) usando «${role.name}». ¿Eliminarlo y reasignar esos bloques a «${fallbackRole.name}»?`
      : `¿Eliminar el rol «${role.name}»?`;
    if (!window.confirm(msg)) return;

    setDeleting(true);
    onError(null);
    try {
      const res = await deleteCarteraStrategyRole(
        role.id,
        hasBlocks && fallbackRole ? fallbackRole.slug : null
      );
      if (res.success) {
        onDeleted();
      } else {
        onError(res.error || 'No se pudo eliminar el rol.');
      }
    } catch (err) {
      onError(err.message || 'Error de conexión.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 p-2 rounded-xl border bg-slate-800/40 border-slate-700/60">
      <input
        type="color"
        value={color}
        onChange={(e) => setColor(e.target.value)}
        className="w-7 h-7 rounded-lg cursor-pointer bg-transparent border-0 p-0 shrink-0"
        title="Color del rol"
      />
      <input
        type="text"
        value={name}
        onChange={(e) => setName(e.target.value)}
        className={`${compactFieldClass} flex-1 min-w-[120px]`}
        placeholder="Nombre del rol"
        maxLength={40}
      />
      <select
        value={behavior}
        onChange={(e) => setBehavior(e.target.value)}
        className={`${compactFieldClass} w-32 shrink-0`}
        title="Comportamiento en motor de estrategia"
      >
        {BEHAVIOR_OPTIONS.map((b) => (
          <option key={b.value} value={b.value}>{b.label}</option>
        ))}
      </select>
      <span className="text-[11px] text-slate-400 whitespace-nowrap px-1">
        {role.category_count ?? 0} {role.category_count === 1 ? 'bloque' : 'bloques'}
      </span>
      <button
        type="button"
        onClick={handleSave}
        disabled={!hasChanges || saving || !name.trim()}
        className="p-1.5 rounded-lg text-slate-400 hover:text-emerald-400 hover:bg-slate-700/60 transition disabled:opacity-30"
        title="Guardar cambios"
      >
        {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
      </button>
      <button
        type="button"
        onClick={handleDelete}
        disabled={deleting || role.is_virtual || allRoles.length <= 1}
        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-slate-700/60 transition disabled:opacity-30"
        title={role.is_virtual ? 'Rol base por defecto' : 'Eliminar rol'}
      >
        {deleting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
      </button>
    </div>
  );
}

export default function CategoriesModal({
  onClose,
  onSaved,
  initialTab = 'blocks',
  profileId = null,
  profileName = null
}) {
  const [tab, setTab] = useState(initialTab); // 'blocks' | 'roles'
  const [categories, setCategories] = useState([]);
  const [roles, setRoles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // New block state
  const [newName, setNewName] = useState('');
  const [newColor, setNewColor] = useState(DEFAULT_CATEGORY_COLOR);
  const [newParentId, setNewParentId] = useState('');
  const [newRoleGroup, setNewRoleGroup] = useState('risk');
  const [newDefaultRiskLevel, setNewDefaultRiskLevel] = useState('');
  const [creating, setCreating] = useState(false);

  // New role state
  const [newRoleName, setNewRoleName] = useState('');
  const [newRoleColor, setNewRoleColor] = useState('#06b6d4');
  const [newRoleBehavior, setNewRoleBehavior] = useState('structural');
  const [creatingRole, setCreatingRole] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [catRes, roleRes] = await Promise.all([
        fetchCarteraCategories(profileId),
        fetchCarteraStrategyRoles(profileId)
      ]);
      if (catRes.success) {
        setCategories(catRes.data || []);
      } else {
        setError(catRes.error || 'Error al cargar los bloques.');
      }
      if (roleRes.success) {
        const list = roleRes.data || [];
        setRoles(list);
        if (list.length > 0) {
          const activeRole = list.find((r) => r.slug === newRoleGroup) || list[0];
          if (activeRole.slug !== newRoleGroup) {
            setNewRoleGroup(activeRole.slug);
          }
          setNewColor((prev) => (prev === DEFAULT_CATEGORY_COLOR && activeRole.color ? activeRole.color : prev));
        }
      }
    } catch (err) {
      setError(err.message || 'Error de conexión.');
    } finally {
      setLoading(false);
    }
  }, [newRoleGroup, profileId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const { topBlocks, childrenByParent } = useMemo(() => {
    const tops = [];
    const byParent = new Map();
    for (const c of categories) {
      if (c.parent_id) {
        if (!byParent.has(c.parent_id)) byParent.set(c.parent_id, []);
        byParent.get(c.parent_id).push(c);
      } else {
        tops.push(c);
      }
    }
    return { topBlocks: tops, childrenByParent: byParent };
  }, [categories]);

  const handleCreateBlock = async (e) => {
    e.preventDefault();
    if (!newName.trim()) {
      setError('El nombre es obligatorio.');
      return;
    }
    setCreating(true);
    setError(null);
    try {
      const payload = {
        name: newName.trim(),
        color: newColor,
        parent_id: newParentId ? Number(newParentId) : null,
        ...(profileId ? { profile_id: profileId } : {})
      };
      if (!newParentId) {
        payload.role_group = newRoleGroup;
        payload.default_risk_level = newDefaultRiskLevel || null;
      }
      const res = await createCarteraCategory(payload);
      if (res.success) {
        setNewName('');
        setNewParentId('');
        setNewDefaultRiskLevel('');
        const roleColor = roles.find((r) => r.slug === newRoleGroup)?.color || DEFAULT_CATEGORY_COLOR;
        setNewColor(roleColor);
        await loadAll();
      } else {
        setError(res.error || 'Error al crear el bloque.');
      }
    } catch (err) {
      setError(err.message || 'Error de conexión.');
    } finally {
      setCreating(false);
    }
  };

  const handleCreateRole = async (e) => {
    e.preventDefault();
    if (!newRoleName.trim()) {
      setError('El nombre del rol es obligatorio.');
      return;
    }
    setCreatingRole(true);
    setError(null);
    try {
      const res = await createCarteraStrategyRole({
        name: newRoleName.trim(),
        color: newRoleColor,
        behavior: newRoleBehavior,
        ...(profileId ? { profile_id: profileId } : {})
      });
      if (res.success) {
        setNewRoleName('');
        setNewRoleColor('#06b6d4');
        setNewRoleBehavior('structural');
        await loadAll();
      } else {
        setError(res.error || 'Error al crear el rol.');
      }
    } catch (err) {
      setError(err.message || 'Error de conexión.');
    } finally {
      setCreatingRole(false);
    }
  };

  const handleClose = () => {
    onSaved?.();
    onClose();
  };

  return (
    <ModalShell
      title={profileName ? `Bloques y Roles · ${profileName}` : 'Bloques estratégicos y Roles'}
      onClose={handleClose}
      maxWidth="max-w-2xl"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SegmentedControl
            value={tab}
            onChange={setTab}
            options={[
              { value: 'blocks', label: `Bloques (${categories.length})` },
              { value: 'roles', label: `Roles Estratégicos (${roles.length})` }
            ]}
          />
        </div>

        {error && <ErrorBox message={error} />}

        {tab === 'blocks' ? (
          <>
            <p className="text-xs text-slate-400">
              Organizá tu estrategia en bloques Nivel 1 (ej. Core, Satélite, Asimétrico) y sub-bloques opcionales Nivel 2. Los activos asignados a un sub-bloque suben automáticamente al bloque padre.
            </p>

            {loading && categories.length === 0 ? (
              <div className="flex items-center justify-center py-8">
                <Loader2 className="w-6 h-6 text-emerald-500 animate-spin" />
              </div>
            ) : (
              <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                {topBlocks.length === 0 ? (
                  <p className="text-xs text-slate-400 text-center py-4">
                    No hay bloques creados todavía.
                  </p>
                ) : (
                  topBlocks.map((cat) => {
                    const kids = childrenByParent.get(cat.id) || [];
                    return (
                      <div key={cat.id} className="space-y-1.5">
                        <CategoryRow
                          key={`${cat.id}-${cat.name}-${cat.color}-${cat.role_group}-${cat.default_risk_level || ''}`}
                          category={cat}
                          topBlocks={topBlocks}
                          roles={roles}
                          isChild={false}
                          onUpdated={loadAll}
                          onDeleted={loadAll}
                          onError={setError}
                        />
                        {kids.map((ch) => (
                          <CategoryRow
                            key={`${ch.id}-${ch.name}-${ch.color}-${ch.parent_id}`}
                            category={ch}
                            topBlocks={topBlocks}
                            roles={roles}
                            isChild
                            onUpdated={loadAll}
                            onDeleted={loadAll}
                            onError={setError}
                          />
                        ))}
                      </div>
                    );
                  })
                )}
              </div>
            )}

            <form onSubmit={handleCreateBlock} className="pt-3 border-t border-slate-800 space-y-2.5">
              <p className="text-xs font-semibold text-slate-300">Nuevo bloque o sub-bloque</p>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="color"
                  value={newColor}
                  onChange={(e) => setNewColor(e.target.value)}
                  className="w-8 h-8 rounded-lg cursor-pointer bg-transparent border-0 p-0 shrink-0"
                  title="Color"
                />
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className={`${compactFieldClass} flex-1 min-w-[140px]`}
                  placeholder="Nombre (ej. Core, Calidad / Compounders...)"
                  maxLength={40}
                />
                <select
                  value={newParentId}
                  onChange={(e) => {
                    const nextParentId = e.target.value;
                    setNewParentId(nextParentId);
                    if (nextParentId) {
                      const parent = topBlocks.find((p) => String(p.id) === nextParentId);
                      if (parent?.color) setNewColor(parent.color);
                    } else {
                      const role = roles.find((r) => r.slug === newRoleGroup);
                      if (role?.color) setNewColor(role.color);
                    }
                  }}
                  className={`${compactFieldClass} w-44 shrink-0`}
                  title="Nivel jerárquico"
                >
                  <option value="">Bloque Nivel 1</option>
                  {topBlocks.map((p) => (
                    <option key={p.id} value={p.id}>Sub-bloque de {p.name}</option>
                  ))}
                </select>
                {!newParentId && (
                  <>
                    <select
                      value={newRoleGroup}
                      onChange={(e) => {
                        const nextSlug = e.target.value;
                        setNewRoleGroup(nextSlug);
                        const role = roles.find((r) => r.slug === nextSlug);
                        if (role?.color) setNewColor(role.color);
                      }}
                      className={`${compactFieldClass} w-32 shrink-0`}
                      title="Rol estratégico"
                    >
                      {roles.map((r) => (
                        <option key={r.slug} value={r.slug}>{r.name}</option>
                      ))}
                    </select>
                    <select
                      value={newDefaultRiskLevel}
                      onChange={(e) => setNewDefaultRiskLevel(e.target.value)}
                      className={`${compactFieldClass} w-28 shrink-0`}
                      title="Riesgo default del bloque"
                    >
                      <option value="">Riesgo: —</option>
                      {RISK_LEVELS.map((rl) => (
                        <option key={rl.value} value={rl.value}>{rl.label}</option>
                      ))}
                    </select>
                  </>
                )}
                <button
                  type="submit"
                  disabled={creating || !newName.trim()}
                  className={primaryButtonClass}
                >
                  {creating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                  Agregar
                </button>
              </div>
            </form>
          </>
        ) : (
          <>
            <p className="text-xs text-slate-400">
              Creá o renombrá roles estratégicos libres (ej. <em>Crecimiento</em>, <em>Flujo / Renta</em>, <em>Estabilidad</em>). El comportamiento define si el rol suma al plan estructural, se excluye con «Simular sin tácticos» o queda archivado.
            </p>

            <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
              {roles.map((role) => (
                <RoleRow
                  key={`${role.id}-${role.slug}-${role.name}-${role.color}-${role.behavior}`}
                  role={role}
                  allRoles={roles}
                  profileId={profileId}
                  onUpdated={loadAll}
                  onDeleted={loadAll}
                  onError={setError}
                />
              ))}
            </div>

            <form onSubmit={handleCreateRole} className="pt-3 border-t border-slate-800 space-y-2.5">
              <p className="text-xs font-semibold text-slate-300">Nuevo rol personalizado</p>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="color"
                  value={newRoleColor}
                  onChange={(e) => setNewRoleColor(e.target.value)}
                  className="w-8 h-8 rounded-lg cursor-pointer bg-transparent border-0 p-0 shrink-0"
                  title="Color"
                />
                <input
                  type="text"
                  value={newRoleName}
                  onChange={(e) => setNewRoleName(e.target.value)}
                  className={`${compactFieldClass} flex-1 min-w-[150px]`}
                  placeholder="Ej. Flujo / Renta, Estabilidad..."
                  maxLength={40}
                />
                <select
                  value={newRoleBehavior}
                  onChange={(e) => setNewRoleBehavior(e.target.value)}
                  className={`${compactFieldClass} w-36 shrink-0`}
                  title="Comportamiento"
                >
                  {BEHAVIOR_OPTIONS.map((b) => (
                    <option key={b.value} value={b.value}>{b.label}</option>
                  ))}
                </select>
                <button
                  type="submit"
                  disabled={creatingRole || !newRoleName.trim()}
                  className={primaryButtonClass}
                >
                  {creatingRole ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                  Crear rol
                </button>
              </div>
            </form>
          </>
        )}

        <div className="flex justify-end pt-2 border-t border-slate-800">
          <button type="button" onClick={handleClose} className={secondaryButtonClass}>
            Listo
          </button>
        </div>
      </div>
    </ModalShell>
  );
}
