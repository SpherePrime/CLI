package dialog

import (
	"cmp"
	"context"
	"fmt"
	"log/slog"
	"slices"
	"strings"
	"time"

	"github.com/SpherePrime/CLI/internal/agent/primeai"
	"github.com/SpherePrime/CLI/internal/config"
	"github.com/SpherePrime/CLI/internal/ui/common"
	"github.com/SpherePrime/CLI/internal/ui/list"
	"github.com/SpherePrime/CLI/internal/ui/styles"
	"github.com/SpherePrime/CLI/internal/ui/util"
	"github.com/SpherePrime/CLI/vendordeps/bubbles/v2/help"
	"github.com/SpherePrime/CLI/vendordeps/bubbles/v2/key"
	"github.com/SpherePrime/CLI/vendordeps/bubbles/v2/textinput"
	tea "github.com/SpherePrime/CLI/vendordeps/bubbletea/v2"
	"github.com/SpherePrime/CLI/vendordeps/catwalk/pkg/catwalk"
	uv "github.com/SpherePrime/CLI/vendordeps/dwertyfa288/ultraviolet"
	"github.com/SpherePrime/CLI/vendordeps/lipgloss/v2"
	"github.com/SpherePrime/CLI/vendordeps/sahilm/fuzzy"
)

// ModelType represents the type of model to select.
type ModelType int

const (
	ModelTypeLarge ModelType = iota
	ModelTypeSmall
	ModelTypeOrchestrator
)

type orchestratorPickRole uint8

const (
	orchestratorPickNone orchestratorPickRole = iota
	orchestratorPickPlanner
	orchestratorPickExecutor
)

// String returns the string representation of the [ModelType].
func (mt ModelType) String() string {
	switch mt {
	case ModelTypeLarge:
		return "Large Task"
	case ModelTypeSmall:
		return "Small Task"
	case ModelTypeOrchestrator:
		return "Orchestrator"
	default:
		return "Unknown"
	}
}

// Config returns the corresponding config model type.
func (mt ModelType) Config() config.SelectedModelType {
	switch mt {
	case ModelTypeLarge:
		return config.SelectedModelTypeLarge
	case ModelTypeSmall:
		return config.SelectedModelTypeSmall
	default:
		return ""
	}
}

// Placeholder returns the input placeholder for the model type.
func (mt ModelType) Placeholder() string {
	switch mt {
	case ModelTypeLarge:
		return largeModelInputPlaceholder
	case ModelTypeSmall:
		return smallModelInputPlaceholder
	case ModelTypeOrchestrator:
		return orchestratorMenuInputPlaceholder
	default:
		return ""
	}
}

const (
	onboardingModelInputPlaceholder = "Find your fave"
	largeModelInputPlaceholder      = "Choose a model for large, complex tasks"
	smallModelInputPlaceholder      = "Choose a model for small, simple tasks"
	orchestratorMenuInputPlaceholder = "Select an Orchestrator option"
)

// ModelsID is the identifier for the model selection dialog.
const ModelsID = "models"

const defaultModelsDialogMaxWidth = 73

// Models represents a model selection dialog.
type Models struct {
	com          *common.Common
	isOnboarding bool

	// agentID scopes the dialog to a subagent: selections are pinned to
	// that agent instead of updating the global model.
	agentID string

	modelType    ModelType
	orchPickRole orchestratorPickRole
	providers    []catwalk.Provider
	accessLookup func(modelID string) (primeai.ModelAccess, bool)

	keyMap struct {
		Tab      key.Binding
		UpDown   key.Binding
		Select   key.Binding
		Edit     key.Binding
		Next     key.Binding
		Previous key.Binding
		Close    key.Binding
	}
	list  *ModelsList
	input textinput.Model
	help  help.Model

	// mouse gives the list full pointer support: click a row to select
	// it, click it again to switch, drag the scrollbar, wheel to scroll.
	mouse ListMouse
}

var _ Dialog = (*Models)(nil)

// NewModels creates a new Models dialog.
func NewModels(com *common.Common, isOnboarding bool) (*Models, error) {
	return NewModelsForAgent(com, isOnboarding, "")
}

// NewModelsForAgent creates a new Models dialog. When agentID is set, the
// dialog pins the chosen model to that subagent instead of updating the
// global large/small model.
func NewModelsForAgent(com *common.Common, isOnboarding bool, agentID string) (*Models, error) {
	t := com.Styles
	m := &Models{}
	m.com = com
	m.isOnboarding = isOnboarding
	m.agentID = agentID

	if agentID != "" {
		cfg := com.Config()
		if agent, ok := cfg.Agents[agentID]; ok && agent.Model == config.SelectedModelTypeSmall {
			m.modelType = ModelTypeSmall
		}
	}

	help := help.New()
	help.Styles = t.DialogHelpStyles()

	m.help = help
	m.list = NewModelsList(t)
	m.list.Focus()
	m.list.SetSelected(0)

	m.input = textinput.New()
	m.input.SetVirtualCursor(false)
	m.input.Placeholder = onboardingModelInputPlaceholder
	m.input.SetStyles(com.Styles.TextInput)
	m.input.Focus()

	m.keyMap.Tab = key.NewBinding(
		key.WithKeys("tab", "shift+tab"),
		key.WithHelp("tab", "toggle type"),
	)
	m.keyMap.Select = key.NewBinding(
		key.WithKeys("enter", "ctrl+y"),
		key.WithHelp("enter", "confirm"),
	)
	m.keyMap.Edit = key.NewBinding(
		key.WithKeys("ctrl+e"),
		key.WithHelp("ctrl+e", "edit"),
	)
	m.keyMap.UpDown = key.NewBinding(
		key.WithKeys("up", "down"),
		key.WithHelp("↑/↓", "choose"),
	)
	m.keyMap.Next = key.NewBinding(
		key.WithKeys("down", "ctrl+n"),
		key.WithHelp("↓", "next item"),
	)
	m.keyMap.Previous = key.NewBinding(
		key.WithKeys("up", "ctrl+p"),
		key.WithHelp("↑", "previous item"),
	)
	m.keyMap.Close = CloseKey

	// A stale catalog must not keep this dialog from opening: it is the
	// only way for the user to choose a model.
	var err error
	m.providers, err = config.Providers(m.com.Config())
	if err != nil {
		if len(m.providers) == 0 {
			return nil, fmt.Errorf("failed to get providers: %w", err)
		}
		slog.Warn("Listing the previously known providers", "error", err)
	}

	if err := m.setProviderItems(); err != nil {
		return nil, fmt.Errorf("failed to set provider items: %w", err)
	}

	return m, nil
}

// ID implements Dialog.
func (m *Models) ID() string {
	return ModelsID
}

// AgentID reports which agent this picker is scoped to, empty for the global
// one. Exposed so callers can tell a per-worker picker from the global picker
// without reaching into the dialog's fields.
func (m *Models) AgentID() string {
	return m.agentID
}

// Refresh rebuilds the dialog's list items from the current configuration.
func (m *Models) Refresh() error {
	return m.setProviderItems()
}

type primeAIModelsRefreshedMsg struct{}

func (m *Models) RefreshCmd() tea.Cmd {
	cfg := m.com.Config()
	if cfg == nil || cfg.Options == nil || cfg.Options.DisableDefaultProviders {
		return nil
	}
	return func() tea.Msg {
		ctx, cancel := context.WithTimeout(context.Background(), 2500*time.Millisecond)
		defer cancel()
		if refresher, ok := m.com.Workspace.(interface {
			RefreshPrimeAIIfStale(context.Context, time.Duration) error
		}); ok {
			_ = refresher.RefreshPrimeAIIfStale(ctx, 20*time.Second)
		} else if storeOwner, ok := m.com.Workspace.(interface {
			Store() *config.ConfigStore
		}); ok && storeOwner.Store() != nil {
			_ = storeOwner.Store().RefreshPrimeAIIfStale(ctx, 20*time.Second)
		} else {
			_ = config.RefreshPrimeAIIfStale(ctx, 20*time.Second)
		}
		return primeAIModelsRefreshedMsg{}
	}
}

// HandleMsg implements Dialog.
func (m *Models) HandleMsg(msg tea.Msg) Action {
	switch msg := msg.(type) {
	case primeAIModelsRefreshedMsg:
		providers, err := config.Providers(m.com.Config())
		if err == nil && len(providers) > 0 {
			m.providers = providers
		}
		if err := m.setProviderItems(); err != nil {
			return ActionCmd{util.ReportError(err)}
		}
		if q := m.input.Value(); q != "" {
			m.list.Focus()
			m.list.SetFilter(q)
			m.list.SelectFirst()
			m.list.ScrollToTop()
		}
		return nil
	case tea.PasteMsg:
		// The filter field is the only text input here.
		prevValue := m.input.Value()
		var cmd tea.Cmd
		m.input, cmd = m.input.Update(msg)
		if value := m.input.Value(); value != prevValue {
			m.list.Focus()
			m.list.SetFilter(value)
			m.list.SelectFirst()
			m.list.ScrollToTop()
		}
		return ActionCmd{cmd}
	case tea.KeyPressMsg:
		switch {
		case key.Matches(msg, m.keyMap.Close):
			if m.modelType == ModelTypeOrchestrator && m.orchPickRole != orchestratorPickNone {
				m.orchPickRole = orchestratorPickNone
				m.input.SetValue("")
				m.list.SetFilter("")
				if err := m.setProviderItems(); err != nil {
					return ActionCmd{util.ReportError(err)}
				}
				return nil
			}
			return ActionClose{}
		case key.Matches(msg, m.keyMap.Previous):
			m.list.Focus()
			if m.list.IsSelectedFirst() {
				m.list.SelectLast()
			} else {
				m.list.SelectPrev()
			}
			m.list.ScrollToSelected()
		case key.Matches(msg, m.keyMap.Next):
			m.list.Focus()
			if m.list.IsSelectedLast() {
				m.list.SelectFirst()
			} else {
				m.list.SelectNext()
			}
			m.list.ScrollToSelected()
		case key.Matches(msg, m.keyMap.Select, m.keyMap.Edit):
			return m.activateModel(m.list.Selected(), key.Matches(msg, m.keyMap.Edit))
		case key.Matches(msg, m.keyMap.Tab):
			if m.isOnboarding {
				break
			}
			m.orchPickRole = orchestratorPickNone
			m.input.SetValue("")
			m.list.SetFilter("")
			if m.agentID != "" {
				if m.modelType == ModelTypeLarge {
					m.modelType = ModelTypeSmall
				} else {
					m.modelType = ModelTypeLarge
				}
			} else {
				if msg.String() == "shift+tab" {
					switch m.modelType {
					case ModelTypeLarge:
						m.modelType = ModelTypeOrchestrator
					case ModelTypeSmall:
						m.modelType = ModelTypeLarge
					default:
						m.modelType = ModelTypeSmall
					}
				} else {
					switch m.modelType {
					case ModelTypeLarge:
						m.modelType = ModelTypeSmall
					case ModelTypeSmall:
						m.modelType = ModelTypeOrchestrator
					default:
						m.modelType = ModelTypeLarge
					}
				}
			}
			if err := m.setProviderItems(); err != nil {
				return ActionCmd{util.ReportError(err)}
			}
		default:
			prevValue := m.input.Value()
			var cmd tea.Cmd
			m.input, cmd = m.input.Update(msg)
			value := m.input.Value()
			if value != prevValue {
				m.list.Focus()
				m.list.SetFilter(value)
				m.list.SelectFirst()
				m.list.ScrollToTop()
			}
			return ActionCmd{cmd}
		}
	case common.CoalescedWheelMsg, tea.MouseClickMsg, tea.MouseMotionMsg, tea.MouseReleaseMsg:
		return m.mouse.HandleMsg(msg, m.list, func(idx int) Action { return m.activateModel(idx, false) })
	}
	return nil
}

// activateModel switches to the model at idx, or returns nil when there is
// nothing to switch to. Shared by the enter key and by a click on a row.
// isEdit is set when the user asked to re-authenticate rather than to switch.
func (m *Models) activateModel(idx int, isEdit bool) Action {
	if orchItem, ok := m.list.ItemAt(idx).(*orchestratorMenuItem); ok {
		return m.activateOrchestratorMenuItem(orchItem)
	}

	// The "Default" row is not a model, it is the absence of a pin.
	if _, ok := m.list.ItemAt(idx).(*agentDefaultItem); ok {
		if m.modelType == ModelTypeOrchestrator && m.orchPickRole != orchestratorPickNone {
			empty := config.SelectedModel{}
			role := m.orchPickRole
			m.orchPickRole = orchestratorPickNone
			m.input.SetValue("")
			m.list.SetFilter("")
			if role == orchestratorPickPlanner {
				return ActionUpdateOrchestrator{Planner: &empty}
			}
			return ActionUpdateOrchestrator{Executor: &empty}
		}
		if m.agentID == "" {
			return nil
		}
		return ActionClearAgentModel{AgentID: m.agentID}
	}

	modelItem, ok := m.list.ItemAt(idx).(*ModelItem)
	if !ok || modelItem == nil {
		return nil
	}
	if modelItem.IsLocked() {
		return ActionCmd{Cmd: util.ReportWarn(m.lockedModelMessage(modelItem))}
	}

	if m.modelType == ModelTypeOrchestrator && m.orchPickRole != orchestratorPickNone {
		sel := modelItem.SelectedModel()
		role := m.orchPickRole
		m.orchPickRole = orchestratorPickNone
		m.input.SetValue("")
		m.list.SetFilter("")
		if role == orchestratorPickPlanner {
			return ActionUpdateOrchestrator{Planner: &sel}
		}
		return ActionUpdateOrchestrator{Executor: &sel}
	}

	if m.agentID != "" {
		return ActionSetAgentModel{
			AgentID: m.agentID,
			Model:   modelItem.SelectedModel(),
		}
	}

	return ActionSelectModel{
		Provider:       modelItem.prov,
		Model:          modelItem.SelectedModel(),
		ModelType:      modelItem.SelectedModelType(),
		ReAuthenticate: isEdit,
	}
}

func (m *Models) activateOrchestratorMenuItem(item *orchestratorMenuItem) Action {
	cfg := m.com.Config()
	switch item.id {
	case orchMenuToggleID:
		next := !cfg.IsOrchestratorEnabled("")
		return ActionUpdateOrchestrator{Enabled: &next}
	case orchMenuFinalReviewID:
		next := !cfg.OrchestratorFinalReviewEnabled()
		return ActionUpdateOrchestrator{FinalReview: &next}
	case orchMenuPlannerID:
		m.orchPickRole = orchestratorPickPlanner
		m.input.SetValue("")
		m.list.SetFilter("")
		if err := m.setProviderItems(); err != nil {
			return ActionCmd{util.ReportError(err)}
		}
		return nil
	case orchMenuExecutorID:
		m.orchPickRole = orchestratorPickExecutor
		m.input.SetValue("")
		m.list.SetFilter("")
		if err := m.setProviderItems(); err != nil {
			return ActionCmd{util.ReportError(err)}
		}
		return nil
	default:
		return nil
	}
}


func (m *Models) lockedModelMessage(item *ModelItem) string {
	plan := strings.TrimSpace(item.access.PlanLabel)
	if plan == "" && len(item.access.AllowedTariffNames) > 0 {
		plan = strings.Join(item.access.AllowedTariffNames, ", ")
	}
	if plan != "" {
		return m.com.LSprintf("info.model_requires_subscription", plan)
	}
	return m.com.L("info.model_locked")
}

func (m *Models) primeAIAccess(modelID string) (primeai.ModelAccess, bool) {
	if m.accessLookup != nil {
		return m.accessLookup(modelID)
	}
	return config.PrimeAIModelAccess(modelID)
}

// BackspaceDeletesText implements [BackspaceAware].
func (m *Models) BackspaceDeletesText() bool {
	return BackspaceDeletesText(m.input)
}

// Cursor returns the cursor for the dialog.
func (m *Models) Cursor() *tea.Cursor {
	return InputCursor(m.com.Styles, m.input.Cursor())
}

// modelTypeRadioView returns the radio view for model type selection.
func (m *Models) modelTypeRadioView() string {
	t := m.com.Styles
	textStyle := t.Radio.Label
	largeRadioStyle := t.Radio.Off
	smallRadioStyle := t.Radio.Off
	orchRadioStyle := t.Radio.Off
	switch m.modelType {
	case ModelTypeLarge:
		largeRadioStyle = t.Radio.On
	case ModelTypeSmall:
		smallRadioStyle = t.Radio.On
	case ModelTypeOrchestrator:
		orchRadioStyle = t.Radio.On
	}

	largeRadio := largeRadioStyle.Padding(0, 1).Render()
	smallRadio := smallRadioStyle.Padding(0, 1).Render()
	orchRadio := orchRadioStyle.Padding(0, 1).Render()

	return fmt.Sprintf("%s%s %s%s %s%s",
		largeRadio, textStyle.Render(ModelTypeLarge.String()),
		smallRadio, textStyle.Render(ModelTypeSmall.String()),
		orchRadio, textStyle.Render(ModelTypeOrchestrator.String()))
}

// Draw implements [Dialog].
func (m *Models) Draw(scr uv.Screen, area uv.Rectangle) *tea.Cursor {
	t := m.com.Styles
	width := max(0, min(defaultModelsDialogMaxWidth, area.Dx()-t.Dialog.View.GetHorizontalBorderSize()))
	height := max(0, min(defaultDialogHeight, area.Dy()-t.Dialog.View.GetVerticalBorderSize()))
	innerWidth := width - t.Dialog.View.GetHorizontalFrameSize()
	m.input.SetWidth(dialogInputTextWidth(t, m.input, innerWidth))

	listHeight, listTotalHeight, _ := sizeDialogList(t, m.list, innerWidth, height)

	rc := NewRenderContext(t, width)
	if m.agentID != "" {
		rc.Title = m.com.L("cmd.pick_agent_model")
		if agentCfg, ok := m.com.Config().Agents[m.agentID]; ok {
			rc.TitleInfo = agentCfg.Name
		}
	} else {
		rc.Title = "Switch Model"
		rc.TitleInfo = m.modelTypeRadioView()
	}

	if m.isOnboarding {
		titleText := t.Dialog.PrimaryText.Render("To start, let's choose a provider and model.")
		rc.AddPart(titleText)
	}

	inputView := t.Dialog.InputPrompt.Render(m.input.View())
	rc.AddPart(inputView)

	listView := t.Dialog.List.Height(m.list.Height()).Render(m.list.Render())
	scrollable := listView
	listView = joinScrollbar(t, listView, listHeight, listTotalHeight, listHeight, m.list.Offset())
	rc.AddPart(listView)

	rc.Help = renderDialogHelp(t, &m.help, m, innerWidth)

	cur := m.Cursor()

	if m.isOnboarding {
		rc.Title = ""
		rc.TitleInfo = ""
		rc.IsOnboarding = true
		view := rc.Render()
		cur = adjustOnboardingInputCursor(t, cur)
		// Onboarding dialogs render without the View frame, so only the body
		// style insets apply.
		body := dialogBodyRect(area, dialogRectBottomLeft(area, view), listView, rc.Help, lipgloss.Style{}, t.Dialog.List, innerWidth, listHeight)
		m.mouse.Painted(body)
		m.mouse.PaintedJoin(body.Min, scrollable, listHeight, listTotalHeight, listHeight, m.list.Offset())
		DrawOnboardingCursor(scr, area, view, cur)
	} else {
		view := rc.Render()
		body := dialogBodyRect(area, dialogRectCentered(area, view), listView, rc.Help, rc.ViewStyle, t.Dialog.List, innerWidth, listHeight)
		m.mouse.Painted(body)
		m.mouse.PaintedJoin(body.Min, scrollable, listHeight, listTotalHeight, listHeight, m.list.Offset())
		DrawCenterCursor(scr, area, view, cur)
	}
	return cur
}

// ShortHelp returns the short help view.
func (m *Models) ShortHelp() []key.Binding {
	if m.isOnboarding {
		return []key.Binding{
			m.keyMap.UpDown,
			m.keyMap.Select,
		}
	}
	h := []key.Binding{
		m.keyMap.UpDown,
		m.keyMap.Tab,
		m.keyMap.Select,
	}
	if m.isSelectedConfigured() {
		h = append(h, m.keyMap.Edit)
	}
	h = append(h, m.keyMap.Close)
	return h
}

// FullHelp returns the full help view.
func (m *Models) FullHelp() [][]key.Binding {
	return [][]key.Binding{m.ShortHelp()}
}

func (m *Models) isSelectedConfigured() bool {
	selectedItem := m.list.SelectedItem()
	if selectedItem == nil {
		return false
	}
	modelItem, ok := selectedItem.(*ModelItem)
	if !ok {
		return false
	}
	providerID := string(modelItem.prov.ID)
	_, isConfigured := m.com.Config().Providers.Get(providerID)
	return isConfigured
}

// setProviderItems sets the provider items in the list.
func (m *Models) setProviderItems() error {
	t := m.com.Styles
	cfg := m.com.Config()

	if m.modelType == ModelTypeOrchestrator && m.orchPickRole == orchestratorPickNone {
		m.setOrchestratorMenuItems(cfg)
		return nil
	}

	var selectedItemID string
	selectedType := m.modelType.Config()
	currentModel := cfg.Models[selectedType]
	if m.modelType == ModelTypeOrchestrator {
		switch m.orchPickRole {
		case orchestratorPickPlanner:
			currentModel = cfg.ResolveOrchestratorPlanner("")
		case orchestratorPickExecutor:
			currentModel = cfg.ResolveOrchestratorExecutor()
		}
	}
	if m.agentID != "" {
		if agent, ok := cfg.Agents[m.agentID]; ok && agent.ModelOverride != nil {
			currentModel = *agent.ModelOverride
		}
	}
	recentItems := cfg.RecentModels[selectedType]

	// Track providers already added to avoid duplicates
	addedProviders := make(map[string]bool)

	// Get a list of known providers to compare against
	knownProviders, err := config.Providers(cfg)
	if err != nil && len(knownProviders) == 0 {
		return fmt.Errorf("failed to get providers: %w", err)
	}

	containsProviderFunc := func(id string) func(p catwalk.Provider) bool {
		return func(p catwalk.Provider) bool {
			return p.ID == catwalk.InferenceProvider(id)
		}
	}

	// itemsMap contains the keys of added model items.
	itemsMap := make(map[string]*ModelItem)
	groups := []ModelGroup{}
	for id, p := range cfg.Providers.Seq2() {
		if p.Disable {
			continue
		}

		// Check if this provider is not in the known providers list
		if !slices.ContainsFunc(knownProviders, containsProviderFunc(id)) ||
			!slices.ContainsFunc(m.providers, containsProviderFunc(id)) {
			provider := p.ToProvider()

			// Add this unknown provider to the list
			name := cmp.Or(p.Name, id)

			addedProviders[id] = true

			group := NewModelGroup(t, name, true)
			for _, model := range p.Models {
				if config.IsImageOutputModel(model) {
					continue
				}
				if id == primeai.Name && model.ID == primeai.AutomaticModelID {
					continue
				}
				item := NewModelItem(t, provider, model, m.modelType, false)
				if id == primeai.Name {
					if access, ok := m.primeAIAccess(model.ID); ok {
						item.SetAccess(access)
					}
				}
				group.AppendItems(item)
				itemsMap[item.ID()] = item
				if model.ID == currentModel.Model && string(provider.ID) == currentModel.Provider {
					selectedItemID = item.ID()
				}
			}
			if len(group.Items) > 0 {
				groups = append(groups, group)
			}
		}
	}

	// Now add known providers from the predefined list.
	// Providers already has Hyper at the front of the list.
	for _, provider := range m.providers {
		providerID := string(provider.ID)
		if addedProviders[providerID] {
			continue
		}

		providerConfig, providerConfigured := cfg.Providers.Get(providerID)
		if providerConfigured && providerConfig.Disable {
			continue
		}

		// Hide known providers that are not configured in the user's
		// config, so the dialog does not get cluttered with empty
		// provider sections.
		if !providerConfigured {
			continue
		}

		displayProvider := provider
		{
			displayProvider.Name = cmp.Or(providerConfig.Name, displayProvider.Name)
			if provider.ID != catwalk.InferenceProvider(primeai.Name) || len(displayProvider.Models) == 0 {
				modelIndex := make(map[string]int, len(displayProvider.Models))
				for i, model := range displayProvider.Models {
					modelIndex[model.ID] = i
				}
				for _, model := range providerConfig.Models {
					if model.ID == "" {
						continue
					}
					if idx, ok := modelIndex[model.ID]; ok {
						if model.Name != "" {
							displayProvider.Models[idx].Name = model.Name
						}
						continue
					}
					model.Name = cmp.Or(model.Name, model.ID)
					displayProvider.Models = append(displayProvider.Models, model)
					modelIndex[model.ID] = len(displayProvider.Models) - 1
				}
			}
		}

		name := cmp.Or(displayProvider.Name, providerID)

		// The OpenAI provider holds exactly one credential. Signed in
		// with ChatGPT, only the models the subscription grants are
		// usable, so they are all the section lists; the API catalog
		// would only 404. Without a login the section is the API catalog.
		if provider.ID == catwalk.InferenceProviderOpenAI && providerConfig.OAuthToken != nil {
			group := NewModelGroup(t, name, true)
			for _, model := range providerConfig.ChatGPTModels {
				item := NewModelItem(t, provider, model, m.modelType, false)
				group.AppendItems(item)
				itemsMap[item.ID()] = item
				if model.ID == currentModel.Model && string(provider.ID) == currentModel.Provider {
					selectedItemID = item.ID()
				}
			}
			if len(group.Items) > 0 {
				groups = append(groups, group)
			}
			continue
		}

		group := NewModelGroup(t, name, true)
		for _, model := range displayProvider.Models {
			if config.IsImageOutputModel(model) {
				continue
			}
			if providerID == primeai.Name && model.ID == primeai.AutomaticModelID {
				continue
			}
			item := NewModelItem(t, provider, model, m.modelType, false)
			if providerID == primeai.Name {
				if access, ok := m.primeAIAccess(model.ID); ok {
					item.SetAccess(access)
				}
			}
			group.AppendItems(item)
			itemsMap[item.ID()] = item
			if model.ID == currentModel.Model && string(provider.ID) == currentModel.Provider {
				selectedItemID = item.ID()
			}
		}

		groups = append(groups, group)
	}

	if len(recentItems) > 0 {
		recentGroup := NewModelGroup(t, "Recently used", false)

		var validRecentItems []config.SelectedModel
		for _, recent := range recentItems {
			key := modelKey(recent.Provider, recent.Model)
			item, ok := itemsMap[key]
			if !ok {
				continue
			}

			// Show provider for recent items
			recentItem := NewModelItem(t, item.prov, item.model, m.modelType, true)
			recentItem.showProvider = true
			recentItem.SetAccess(item.access)
			item = recentItem

			validRecentItems = append(validRecentItems, recent)
			recentGroup.AppendItems(item)
			if recent.Model == currentModel.Model && recent.Provider == currentModel.Provider {
				selectedItemID = item.ID()
			}
		}

		if len(validRecentItems) != len(recentItems) {
			// FIXME: Does this need to be here? Is it mutating the config during a read?
			if err := m.com.Workspace.SetConfigField(config.ScopeGlobal, fmt.Sprintf("recent_models.%s", selectedType), validRecentItems); err != nil {
				return fmt.Errorf("failed to update recent models: %w", err)
			}
		}

		if len(recentGroup.Items) > 0 {
			groups = append([]ModelGroup{recentGroup}, groups...)
		}
	}

	// A worker's picker opens with "Default" at the top: follow whatever the
	// main agent is running on. It is the setting most agents should be on, so
	// it has to be a row you can see and go back to, not a hidden ctrl+x.
	//
	// The main agent gets it too, marked current. For it the row is a
	// statement rather than a choice, which is the point: picking a model for
	// it changes the session, and that should look different from pinning a
	// worker.
	if m.modelType == ModelTypeOrchestrator && m.orchPickRole != orchestratorPickNone {
		isCurrent := (m.orchPickRole == orchestratorPickPlanner && cfg.Orchestrator.Planner == nil) ||
			(m.orchPickRole == orchestratorPickExecutor && cfg.Orchestrator.Executor == nil)
		info := m.com.L("orch.default_executor_info")
		if m.orchPickRole == orchestratorPickPlanner {
			info = m.com.L("orch.default_planner_info")
		}
		defaultItem := NewAgentDefaultItem(
			m.com.Styles,
			m.com.L("orch.default_model_title"),
			info,
			isCurrent,
		)
		defaultGroup := NewModelGroup(m.com.Styles, m.com.L("orch.group"), false)
		defaultGroup.AppendItems(defaultItem)
		groups = append([]ModelGroup{defaultGroup}, groups...)
		if isCurrent {
			selectedItemID = DefaultAgentModelID
		}
	} else if m.agentID != "" {
		agent, ok := cfg.Agents[m.agentID]
		isCurrent := ok && agent.ModelOverride == nil
		defaultItem := NewAgentDefaultItem(
			m.com.Styles,
			m.com.L("cmd.agent_model_default_info"),
			m.com.L("cmd.agent_model_default_state"),
			isCurrent,
		)
		// The group carries the heading rather than the row. A group with an
		// empty title still costs a list row and renders as a blank line, so
		// the heading goes here and the row says what it means.
		defaultGroup := NewModelGroup(m.com.Styles, m.com.L("cmd.agent_model_default"), false)
		defaultGroup.AppendItems(defaultItem)
		groups = append([]ModelGroup{defaultGroup}, groups...)

		if isCurrent {
			selectedItemID = DefaultAgentModelID
		}
	}

	// Set model groups in the list.
	m.list.SetGroups(groups...)
	m.list.SetSelectedItem(selectedItemID)
	if selectedItemID != "" {
		m.list.ScrollToSelected()
	} else {
		m.list.ScrollToTop()
	}

	// Update placeholder based on model type
	if !m.isOnboarding {
		switch {
		case m.modelType == ModelTypeOrchestrator && m.orchPickRole == orchestratorPickPlanner:
			m.input.Placeholder = m.com.L("orch.planner_placeholder")
		case m.modelType == ModelTypeOrchestrator && m.orchPickRole == orchestratorPickExecutor:
			m.input.Placeholder = m.com.L("orch.executor_placeholder")
		default:
			m.input.Placeholder = m.modelType.Placeholder()
		}
	}

	return nil
}

const (
	orchMenuToggleID      = "__orch_toggle__"
	orchMenuPlannerID     = "__orch_planner__"
	orchMenuExecutorID    = "__orch_executor__"
	orchMenuFinalReviewID = "__orch_final_review__"
)

type orchestratorMenuItem struct {
	*list.Versioned

	t       *styles.Styles
	id      string
	title   string
	info    string
	m       fuzzy.Match
	cache   map[int]string
	focused bool
}

var _ ListItem = (*orchestratorMenuItem)(nil)

func newOrchestratorMenuItem(t *styles.Styles, id, title, info string) *orchestratorMenuItem {
	return &orchestratorMenuItem{
		Versioned: list.NewVersioned(),
		t:         t,
		id:        id,
		title:     title,
		info:      info,
		cache:     make(map[int]string),
	}
}

func (i *orchestratorMenuItem) Finished() bool { return true }
func (i *orchestratorMenuItem) ID() string     { return i.id }
func (i *orchestratorMenuItem) Filter() string { return i.title }

func (i *orchestratorMenuItem) Render(width int) string {
	st := ListItemStyles{
		ItemBlurred:     i.t.Dialog.NormalItem,
		ItemFocused:     i.t.Dialog.SelectedItem,
		InfoTextBlurred: i.t.Dialog.ListItem.InfoBlurred,
		InfoTextFocused: i.t.Dialog.ListItem.InfoFocused,
	}
	return renderItem(st, i.title, i.info, i.focused, width, i.cache, &i.m)
}

func (i *orchestratorMenuItem) SetFocused(focused bool) {
	if i.focused == focused {
		return
	}
	i.cache = nil
	i.focused = focused
	if i.Versioned != nil {
		i.Bump()
	}
}

func (i *orchestratorMenuItem) SetMatch(fm fuzzy.Match) {
	if sameFuzzyMatch(i.m, fm) {
		return
	}
	i.cache = nil
	i.m = fm
	if i.Versioned != nil {
		i.Bump()
	}
}

func (m *Models) setOrchestratorMenuItems(cfg *config.Config) {
	t := m.com.Styles
	enabledStr := m.com.L("status.mode.off")
	if cfg.IsOrchestratorEnabled("") {
		enabledStr = m.com.L("status.mode.on")
	}
	finalReviewStr := m.com.L("status.mode.off")
	if cfg.OrchestratorFinalReviewEnabled() {
		finalReviewStr = m.com.L("status.mode.on")
	}

	plannerLabel := orchestratorModelLabel(cfg, "planner", cfg.ResolveOrchestratorPlanner(""), cfg.Orchestrator.Planner == nil)
	executorLabel := orchestratorModelLabel(cfg, "executor", cfg.ResolveOrchestratorExecutor(), cfg.Orchestrator.Executor == nil)

	group := NewModelGroup(t, m.com.L("orch.group"), cfg.IsOrchestratorEnabled(""))
	group.AppendItems(
		newOrchestratorMenuItem(t, orchMenuToggleID, m.com.L("orch.mode_title"), enabledStr),
		newOrchestratorMenuItem(t, orchMenuPlannerID, m.com.L("orch.planner_title"), plannerLabel),
		newOrchestratorMenuItem(t, orchMenuExecutorID, m.com.L("orch.executor_title"), executorLabel),
		newOrchestratorMenuItem(t, orchMenuFinalReviewID, m.com.L("orch.final_review_title"), finalReviewStr),
	)

	m.list.SetGroups(group)
	m.list.SelectFirst()
	m.list.ScrollToTop()
	if !m.isOnboarding {
		m.input.Placeholder = m.com.L("orch.menu_placeholder")
	}
}

func orchestratorModelLabel(cfg *config.Config, role string, sel config.SelectedModel, isAuto bool) string {
	if sel.Provider == "" || sel.Model == "" {
		return "not set"
	}
	name := sel.Model
	var cm *catwalk.Model
	if cfg != nil {
		cm = cfg.GetModel(sel.Provider, sel.Model)
		if cm != nil && cm.Name != "" {
			name = cm.Name
		}
	}
	if isAuto {
		name += " (auto)"
	}
	var reasoningMode string
	if cm != nil && (cm.CanReason || sel.HasExplicitReasoningMode()) {
		reasoningMode = config.ResolveOrchestratorRoleReasoning(role, sel, *cm)
	} else if sel.HasExplicitReasoningMode() {
		reasoningMode = sel.EffectiveReasoningMode()
	}
	if reasoningMode != "" && ((cm != nil && cm.CanReason) || reasoningMode != config.ReasoningModeOff) {
		name += " · " + reasoningMode
	}
	return name
}

func modelKey(providerID, modelID string) string {
	if providerID == "" || modelID == "" {
		return ""
	}
	return providerID + ":" + modelID
}
