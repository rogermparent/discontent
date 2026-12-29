import { ActionDispatch, useEffect, useId, useState } from "react";
import { MenuItem } from "../../../controller/types";
import {
  deadLinkReason,
  findDestination,
  type MenuDestination,
} from "../../../controller/destinations";
import { Button } from "@discontent/component-library/components/Button";
import { FieldWrapper } from "@discontent/component-library/components/Form";
import {
  InputListControls,
  KeyListAction,
  useKeyList,
} from "@discontent/component-library/components/Form/inputs/List";
import { SelectInput } from "@discontent/component-library/components/Form/inputs/Select";
import { TextInput } from "@discontent/component-library/components/Form/inputs/Text";
import { MenuFormErrors } from "../../../controller/formState";

/** The picker's value for an address that is none of the site's pages. */
const NO_PAGE = "";

/** How long typing rests before an address is checked. */
const CHECK_AFTER_MS = 600;

/**
 * One item: its name, where it goes, and the items under it. The fields of an
 * item under another are this same component's, named
 * `items[0].children[1].name`, so a save keeps every level.
 */
function MenuItemFields({
  item,
  itemKey,
  index,
  dispatch,
  depth,
  destinations,
}: {
  item?: MenuItem;
  itemKey: string;
  index: number;
  dispatch: ActionDispatch<[action: KeyListAction<MenuItem>]>;
  depth: number;
  destinations?: readonly MenuDestination[];
}) {
  const [name, setName] = useState(item?.name ?? "");
  const [href, setHref] = useState(item?.href ?? "");
  /*
   * The address the warning is about: the one there when typing last paused.
   * Checking as the box is left instead moved the page under a click on
   * Submit, which then missed. None for a row just added, still empty.
   */
  const [checked, setChecked] = useState(item?.href);
  useEffect(() => {
    if (href === "" && checked === undefined) return;
    const timer = setTimeout(() => setChecked(href), CHECK_AFTER_MS);
    return () => clearTimeout(timer);
  }, [href, checked]);
  const [{ values: children }, childDispatch] = useKeyList<MenuItem>(
    item?.children,
  );
  const warningId = useId();

  const page = destinations && findDestination(href, destinations);
  const heading = !href.trim() && children.length > 0;
  const warning =
    destinations && checked === href && !heading
      ? deadLinkReason(href, destinations)
      : undefined;

  return (
    <div>
      <TextInput
        label="Name"
        name={`${itemKey}.name`}
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      {destinations && (
        <SelectInput
          label="Page"
          id={`${itemKey}.page`}
          value={page?.href ?? NO_PAGE}
          options={[
            {
              value: NO_PAGE,
              label: href.trim() ? "Another address" : "Pick a page",
            },
            ...destinations.map((destination) => ({
              value: destination.href,
              label: destination.kind
                ? `${destination.kind}: ${destination.name}`
                : destination.name,
            })),
          ]}
          onValueChange={(picked) => {
            const destination = destinations.find(
              (candidate) => candidate.href === picked,
            );
            setHref(picked);
            /* The page's name is the likely one, unless one was given. */
            if (destination && (!name.trim() || name === page?.name)) {
              setName(destination.name);
            }
          }}
        />
      )}
      <TextInput
        label="Href"
        name={`${itemKey}.href`}
        value={href}
        onChange={(event) => setHref(event.target.value)}
        describedBy={warning && warningId}
      />
      {/* Always there, so a warning that appears is read out. */}
      <p id={warningId} role="status" className="text-sm text-destructive">
        {warning}
      </p>
      {(depth === 0 || children.length > 0) && (
        <FieldWrapper label="Children">
          <div className="pl-2 ml-0.5 border-l-2 border-border">
            <MenuItemRows
              name={`${itemKey}.children`}
              values={children}
              dispatch={childDispatch}
              depth={depth + 1}
              destinations={destinations}
              appendLabel="Append child"
            />
          </div>
        </FieldWrapper>
      )}
      <div className="flex flex-row flex-nowrap justify-center">
        <InputListControls dispatch={dispatch} index={index} />
      </div>
    </div>
  );
}

/** The items at one level, and the button that adds another. */
function MenuItemRows({
  name,
  values,
  dispatch,
  depth,
  destinations,
  appendLabel,
}: {
  name: string;
  values: ReturnType<typeof useKeyList<MenuItem>>[0]["values"];
  dispatch: ActionDispatch<[action: KeyListAction<MenuItem>]>;
  depth: number;
  destinations?: readonly MenuDestination[];
  appendLabel: string;
}) {
  return (
    <>
      <ul>
        {values.map(({ key, defaultValue }, index) => (
          <li key={key} className="flex flex-col my-1">
            <MenuItemFields
              item={defaultValue}
              itemKey={`${name}[${index}]`}
              index={index}
              dispatch={dispatch}
              depth={depth}
              destinations={destinations}
            />
          </li>
        ))}
      </ul>
      <Button
        className="mx-0.5 my-1 w-full"
        onClick={() => {
          dispatch({ type: "APPEND" });
        }}
      >
        {appendLabel}
      </Button>
    </>
  );
}

export function ItemsListInput({
  name,
  id,
  defaultValue,
  label,
  destinations,
}: {
  name: string;
  id: string;
  label: string;
  defaultValue?: MenuItem[];
  placeholder?: string;
  errors?: MenuFormErrors | undefined;
  /**
   * The site's pages, to pick from; an address that is none of them is warned
   * about. Left out, addresses are typed and none is checked.
   */
  destinations?: readonly MenuDestination[];
}) {
  const [{ values }, dispatch] = useKeyList<MenuItem>(defaultValue);
  return (
    <FieldWrapper label={label} id={id}>
      <MenuItemRows
        name={name}
        values={values}
        dispatch={dispatch}
        depth={0}
        destinations={destinations}
        appendLabel="Append"
      />
    </FieldWrapper>
  );
}
