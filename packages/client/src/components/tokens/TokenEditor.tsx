import { type ActorDto, type MemberDto, TOKEN_CONDITIONS, type TokenDto } from "@openvtt/shared";
import { type ReactNode, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { AssetPicker } from "../ui/asset-picker";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { Checkbox, Switch } from "../ui/checkbox";
import { ColorPicker } from "../ui/color-picker";
import { ConfirmDialog } from "../ui/dialog";
import { Field } from "../ui/field";
import { Input } from "../ui/input";
import { PanelSection } from "../ui/panel-section";
import { Select } from "../ui/select";
import { Slider } from "../ui/slider";

interface Props {
  token: TokenDto;
  players: MemberDto[];
  actors: ActorDto[];
  /** Game masters edit everything; a controlling player may only rotate. */
  isGm: boolean;
  /** Floors of the token's scene, bottom to top; the game master can move the token to another one. */
  floors?: { id: string; name: string }[];
  onPatch: (body: object) => void;
  onUpload: (file: File) => void;
  onDelete: () => void;
}

/** A named block of related fields, so a long editor reads as a few short parts. */
function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <PanelSection
      variant="group"
      headingLevel={5}
      title={title}
      className="border-line border-t-[1.5px] pt-3 first-of-type:border-t-0 first-of-type:pt-0"
    >
      {children}
    </PanelSection>
  );
}

/** Fields of the selected token, in three groups (look, health, access). Each change is saved as soon as it is made. */
export function TokenEditor({ token, players, actors, isGm, floors = [], onPatch, onUpload, onDelete }: Props) {
  const { t } = useTranslation();
  const [rotation, setRotation] = useState<number | null>(null);
  const [color, setColor] = useState(token.color);
  // The editor is not remounted when the color or angle changes (that would close the popover and drop slider focus),
  // so the local values follow the token once the server confirms it.
  useEffect(() => setColor(token.color), [token.color]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the extra dependencies are what re-runs the effect
  useEffect(() => setRotation(null), [token.rotation]);
  const changeColor = (next: string) => {
    setColor(next);
    onPatch({ color: next });
  };
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  // Keep the dragged value until the token reports it, so the thumb does not jump back between key presses.
  const commitRotation = (degrees: number) => onPatch({ rotation: degrees });

  return (
    <Card variant="inset" className="grid gap-4" aria-label={t("token.edit")} as="section">
      <h4 className="m-0 text-base">{token.name}</h4>

      <Group title={t("token.groupAppearance")}>
        {isGm && (
          <Field key={`name-${token.name}`} label={t("token.name")}>
            {(control) => (
              <Input
                {...control}
                defaultValue={token.name}
                maxLength={60}
                onBlur={(e) => e.target.value.trim() && e.target.value !== token.name && onPatch({ name: e.target.value })}
              />
            )}
          </Field>
        )}
        <Field label={t("token.rotation")}>
          {(control) => (
            <Slider
              {...control}
              aria-label={t("token.rotation")}
              min={0}
              max={360}
              step={15}
              value={rotation ?? ((token.rotation % 360) + 360) % 360}
              onValueChange={setRotation}
              onValueCommit={commitRotation}
            />
          )}
        </Field>
        {isGm && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <Field key={`size-${token.size}`} label={t("token.size")}>
                {(control) => (
                  <Input
                    {...control}
                    type="number"
                    min={0.25}
                    max={20}
                    step={0.25}
                    defaultValue={token.size}
                    onBlur={(e) => {
                      const size = Number(e.target.value);
                      // An empty or unchanged field sends nothing (an empty one would read as 0, below the minimum).
                      if (e.target.value.trim() !== "" && size !== token.size) onPatch({ size });
                    }}
                  />
                )}
              </Field>
              <Field label={t("token.color")}>
                {(control) => <ColorPicker {...control} value={color} onChange={changeColor} className="w-full" />}
              </Field>
            </div>
            <AssetPicker
              label={t("token.image")}
              assetId={token.assetId}
              name={token.name}
              color={token.color}
              onPick={onUpload}
              onRemove={() => onPatch({ assetId: null })}
            />
            <Field key={`show-name-${token.showName}`} label={t("token.showName")} inline>
              {(control) => (
                <Switch {...control} defaultChecked={token.showName} onChange={(e) => onPatch({ showName: e.target.checked })} />
              )}
            </Field>
          </>
        )}
      </Group>

      <Group title={t("token.groupState")}>
        {!isGm && token.hp !== null && token.hpMax !== null && (
          <Field key={`player-hp-${token.hp}`} label={t("token.hp", { max: token.hpMax })}>
            {(control) => (
              <Input
                {...control}
                type="number"
                min={-9999}
                max={99999}
                step={1}
                defaultValue={token.hp ?? ""}
                onBlur={(e) =>
                  e.target.value !== "" && Number(e.target.value) !== token.hp && onPatch({ hp: Math.round(Number(e.target.value)) })
                }
              />
            )}
          </Field>
        )}
        {isGm && (
          <div className="grid grid-cols-2 gap-3">
            <Field key={`hp-${token.hp}`} label={t("token.hpCurrent")}>
              {(control) => (
                <Input
                  {...control}
                  type="number"
                  min={-9999}
                  max={99999}
                  defaultValue={token.hp ?? ""}
                  onBlur={(e) => {
                    const hp = e.target.value === "" ? null : Math.round(Number(e.target.value));
                    if (hp !== token.hp) onPatch({ hp, ...(hp !== null && token.hpMax === null ? { hpMax: Math.max(hp, 1) } : {}) });
                  }}
                />
              )}
            </Field>
            <Field key={`hp-max-${token.hpMax}`} label={t("token.hpMax")}>
              {(control) => (
                <Input
                  {...control}
                  type="number"
                  min={1}
                  max={99999}
                  defaultValue={token.hpMax ?? ""}
                  onBlur={(e) => {
                    const hpMax = e.target.value === "" ? null : Math.max(1, Math.round(Number(e.target.value)));
                    if (hpMax !== token.hpMax)
                      onPatch({ hpMax, ...(hpMax === null ? { hp: null } : token.hp === null ? { hp: hpMax } : {}) });
                  }}
                />
              )}
            </Field>
          </div>
        )}
        <fieldset className="m-0 grid grid-cols-2 gap-x-3 gap-y-1.5 border-0 p-0">
          <legend className="mb-1 p-0 font-semibold text-label">{t("token.conditions")}</legend>
          {TOKEN_CONDITIONS.map((id) => (
            <Field key={`${id}-${token.conditions.includes(id)}`} label={t(`condition.${id}`)} inline>
              {(control) => (
                <Checkbox
                  {...control}
                  defaultChecked={token.conditions.includes(id)}
                  onChange={(e) =>
                    onPatch({ conditions: e.target.checked ? [...token.conditions, id] : token.conditions.filter((c) => c !== id) })
                  }
                />
              )}
            </Field>
          ))}
        </fieldset>
      </Group>

      {isGm && (
        <Group title={t("token.groupAccess")}>
          {floors.length > 1 && (
            <Field key={`floor-${token.floorId}`} label={t("token.floor")} hint={t("token.floorHint")}>
              {(control) => (
                <Select {...control} defaultValue={token.floorId} onValueChange={(value) => onPatch({ floorId: value })}>
                  {[...floors].reverse().map((floor) => (
                    <option key={floor.id} value={floor.id}>
                      {floor.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          )}
          <Field key={`hidden-${token.hidden}`} label={t("token.hidden")} inline>
            {(control) => <Switch {...control} defaultChecked={token.hidden} onChange={(e) => onPatch({ hidden: e.target.checked })} />}
          </Field>
          <Field key={`actor-${token.actorId}`} label={t("token.actor")}>
            {(control) => (
              <Select {...control} defaultValue={token.actorId ?? ""} onValueChange={(value) => onPatch({ actorId: value || null })}>
                <option value="">{t("token.noActor")}</option>
                {actors.map((actor) => (
                  <option key={actor.id} value={actor.id}>
                    {actor.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          {players.length > 0 && (
            <fieldset className="m-0 grid gap-1.5 border-0 p-0">
              <legend className="mb-1 p-0 font-semibold text-label">{t("token.controllers")}</legend>
              {players.map((member) => (
                <Field key={`${member.userId}-${token.controllerIds.includes(member.userId)}`} label={member.displayName} inline>
                  {(control) => (
                    <Checkbox
                      {...control}
                      defaultChecked={token.controllerIds.includes(member.userId)}
                      onChange={(e) =>
                        onPatch({
                          controllerIds: e.target.checked
                            ? [...token.controllerIds, member.userId]
                            : token.controllerIds.filter((id) => id !== member.userId),
                        })
                      }
                    />
                  )}
                </Field>
              ))}
            </fieldset>
          )}
        </Group>
      )}

      {isGm && (
        <div className="border-line border-t-[1.5px] pt-3">
          <Button variant="danger" onClick={() => setConfirmingDelete(true)}>
            {t("common.delete")}
          </Button>
          <ConfirmDialog
            open={confirmingDelete}
            onOpenChange={setConfirmingDelete}
            title={t("token.deleteTitle", { name: token.name })}
            description={t("token.deleteBody")}
            confirmLabel={t("common.delete")}
            cancelLabel={t("common.cancel")}
            tone="danger"
            onConfirm={() => {
              setConfirmingDelete(false);
              onDelete();
            }}
          />
        </div>
      )}
    </Card>
  );
}
